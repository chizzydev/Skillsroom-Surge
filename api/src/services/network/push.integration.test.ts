import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import { assertE5dDatabase, openFixture } from "../e5d/fixtures.js";
import { communityQueries } from "../../db/queries/communityQueries.js";
import {
  deliverMobilePush,
  reconcileMobilePushReceipts,
  type PushGateway,
} from "./pushDeliveryService.js";
import { mobilePushNotificationService } from "../mobilePushNotificationService.js";
import type { MobilePushOutboxItem } from "../../types/domain.js";
import request from "supertest";
import { createApp } from "../../app.js";
import { createDevAccessToken } from "../devAuthTokenService.js";
async function fixture() {
  const f = await openFixture(),
    installationId = `push-lab-${randomUUID()}`;
  const device = await mobilePushNotificationService.registerDevice(f.b, {
    pushToken: `ExpoPushToken[${randomUUID().replaceAll("-", "")}]`,
    platform: "android",
    installationId,
  });
  const notification = await communityQueries.createNotification({
    userId: f.b.id,
    title: "Synthetic isolated push gate",
    body: "A lab match needs you",
    notificationType: "surge_offer",
    matchRoomId: f.room.id,
    metadata: { offer_id: f.offer.id },
  });
  const lease = randomUUID();
  const row = (
    await dbPool.query(
      `UPDATE mobile_push_outbox SET status='sending',lease_id=$2,lease_until=clock_timestamp()+INTERVAL '2 minutes' WHERE notification_id=$1 RETURNING *`,
      [notification.id, lease],
    )
  ).rows[0];
  return {
    ...f,
    device: device.device,
    installationId,
    notification,
    item: {
      ...row,
      title: notification.title,
      body: notification.body,
      notification_type: notification.notification_type,
      notification_metadata: notification.metadata,
    } as MobilePushOutboxItem,
  };
}
const accepted = (send: (m: object) => void = () => {}): PushGateway => ({
  send: async (m) => {
    send(m);
    return { status: "ok", id: randomUUID() };
  },
  receipts: async () => ({}),
});
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "isolated genuine push delivery state machine",
  () => {
    beforeAll(async () => {
      await assertE5dDatabase();
      vi.spyOn(mobilePushNotificationService, "kick").mockImplementation(
        () => {},
      );
    });
    afterAll(async () => {
      vi.restoreAllMocks();
      await dbPool.end();
    });
    it("isolates device-event acknowledgments and delivery status by notification owner", async () => {
      const f = await fixture(),
        app = createApp(),
        body = {
          notificationId: f.notification.id,
          installationId: f.installationId,
          event: "opened",
        };
      const foreign = await request(app)
        .post("/network/push/events")
        .set("authorization", `Bearer ${createDevAccessToken(f.a)}`)
        .send(body);
      expect((foreign.body.data as { recorded: boolean }).recorded).toBe(false);
      const own = await request(app)
        .post("/network/push/events")
        .set("authorization", `Bearer ${createDevAccessToken(f.b)}`)
        .send(body);
      expect((own.body.data as { recorded: boolean }).recorded).toBe(true);
      const repeat = await request(app)
        .post("/network/push/events")
        .set("authorization", `Bearer ${createDevAccessToken(f.b)}`)
        .send(body);
      expect((repeat.body.data as { recorded: boolean }).recorded).toBe(false);
      const otherStatus = await request(app)
        .get("/network/push/status")
        .set("authorization", `Bearer ${createDevAccessToken(f.a)}`);
      expect(
        (otherStatus.body.data as { events: unknown[] }).events,
      ).toHaveLength(0);
    });
    it("returns player market policy without secrets or treasury addresses and restricts activity to participants", async () => {
      const f = await fixture(),
        outsider = await fixture(),
        app = createApp(),
        token = createDevAccessToken(f.a);
      const status = await request(app)
        .get("/network/status")
        .set("authorization", `Bearer ${token}`);
      expect(status.status).toBe(200);
      expect(status.body.data).toMatchObject({
        reference_valuation_only: true,
        payouts_enabled: false,
      });
      expect(JSON.stringify(status.body)).not.toMatch(
        /api_key|payer_address|private_key/i,
      );
      const activity = await request(app)
        .get("/network/activity")
        .set("authorization", `Bearer ${token}`);
      expect(
        (activity.body.data as { rooms: { id: string }[] }).rooms.some(
          (r: { id: string }) => r.id === f.room.id,
        ),
      ).toBe(true);
      expect(
        (activity.body.data as { rooms: { id: string }[] }).rooms.some(
          (r: { id: string }) => r.id === outsider.room.id,
        ),
      ).toBe(false);
    });
    it("persists a provider ticket, exact offer expiry and recipient; ticket acceptance is not delivery", async () => {
      const f = await fixture();
      let message: Record<string, unknown> = {};
      await deliverMobilePush(
        f.item,
        accepted((m) => {
          message = m as Record<string, unknown>;
        }),
      );
      expect(message.ttl).toBeUndefined();
      expect(message.expiration).toBeGreaterThan(Math.floor(Date.now() / 1000));
      expect(message.data).toMatchObject({
        recipient_user_id: f.b.id,
        metadata: { offer_id: f.offer.id, expires_at: expect.any(String) },
      });
      expect(
        (
          await dbPool.query(
            "SELECT status,delivered_at FROM mobile_push_outbox WHERE id=$1",
            [f.item.id],
          )
        ).rows[0],
      ).toMatchObject({ status: "accepted", delivered_at: null });
    });
    it("checks offer authority at delivery and cancels filled or expired targets", async () => {
      const f = await fixture();
      await dbPool.query(
        "UPDATE surge_offers SET status='expired' WHERE id=$1",
        [f.offer.id],
      );
      let sends = 0;
      await deliverMobilePush(
        f.item,
        accepted(() => sends++),
      );
      expect(sends).toBe(0);
      expect(
        (
          await dbPool.query(
            "SELECT status FROM mobile_push_outbox WHERE id=$1",
            [f.item.id],
          )
        ).rows[0].status,
      ).toBe("cancelled");
    });
    it("publishes only once under racing duplicate workers", async () => {
      const f = await fixture();
      let sends = 0;
      const gateway = accepted(() => sends++);
      await Promise.all([
        deliverMobilePush(f.item, gateway),
        deliverMobilePush(f.item, gateway),
      ]);
      expect(sends).toBe(1);
      expect(
        (
          await dbPool.query(
            "SELECT id FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rowCount,
      ).toBe(1);
    });
    it("preserves ambiguous send outcomes across retry instead of guessing or resending", async () => {
      const f = await fixture();
      let sends = 0;
      const gateway: PushGateway = {
        send: async () => {
          sends++;
          throw Error("Response lost after provider visibility");
        },
        receipts: async () => ({}),
      };
      await deliverMobilePush(f.item, gateway);
      await deliverMobilePush(f.item, gateway);
      expect(sends).toBe(1);
      expect(
        (
          await dbPool.query(
            "SELECT state FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rows[0].state,
      ).toBe("unknown");
    });
    it("recovers a dead worker's send uncertainty without another publication", async () => {
      const f = await fixture();
      await dbPool.query(
        `INSERT INTO mobile_push_deliveries(outbox_id,notification_id,device_id,user_id,state,expires_at,lease_id,lease_until) VALUES($1,$2,$3,$4,'sending',clock_timestamp()+INTERVAL '5 minutes',$5,clock_timestamp()-INTERVAL '1 second')`,
        [f.item.id, f.notification.id, f.device.id, f.b.id, randomUUID()],
      );
      let sends = 0;
      await deliverMobilePush(
        f.item,
        accepted(() => sends++),
      );
      expect(sends).toBe(0);
      expect(
        (
          await dbPool.query(
            "SELECT state FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rows[0].state,
      ).toBe("unknown");
    });
    it("separates provider receipt confirmation and disables invalid device tokens", async () => {
      const f = await fixture();
      await deliverMobilePush(f.item, accepted());
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET next_receipt_at=clock_timestamp()-INTERVAL '1 second' WHERE outbox_id=$1",
        [f.item.id],
      );
      const all = (
        await dbPool.query(
          "SELECT ticket_id FROM mobile_push_deliveries WHERE state='accepted'",
        )
      ).rows;
      await reconcileMobilePushReceipts({
        send: accepted().send,
        receipts: async () =>
          Object.fromEntries(
            all.map((r) => [
              r.ticket_id,
              { status: "error", details: { error: "DeviceNotRegistered" } },
            ]),
          ),
      });
      expect(
        (
          await dbPool.query(
            "SELECT enabled FROM mobile_push_devices WHERE id=$1",
            [f.device.id],
          )
        ).rows[0].enabled,
      ).toBe(false);
    });
    it("keeps pending receipts pending, then records an actual FCM handoff", async () => {
      const f = await fixture();
      let id = "";
      await deliverMobilePush(f.item, {
        send: async () => ({ status: "ok", id: (id = randomUUID()) }),
        receipts: async () => ({}),
      });
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET next_receipt_at=clock_timestamp()-INTERVAL '1 second' WHERE outbox_id=$1",
        [f.item.id],
      );
      await reconcileMobilePushReceipts(accepted());
      expect(
        (
          await dbPool.query(
            "SELECT state FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rows[0].state,
      ).toBe("accepted");
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET next_receipt_at=clock_timestamp()-INTERVAL '1 second' WHERE outbox_id=$1",
        [f.item.id],
      );
      await reconcileMobilePushReceipts({
        send: accepted().send,
        receipts: async () => ({ [id]: { status: "ok" } }),
      });
      expect(
        (
          await dbPool.query(
            "SELECT state FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rows[0].state,
      ).toBe("delivered");
    });
    it("rotates tokens and account ownership without old-account unregister disabling the new owner", async () => {
      const f = await fixture(),
        next = `ExpoPushToken[${randomUUID().replaceAll("-", "")}]`;
      await mobilePushNotificationService.registerDevice(f.a, {
        pushToken: next,
        platform: "android",
        installationId: f.installationId,
      });
      expect(
        (
          await dbPool.query(
            "SELECT enabled FROM mobile_push_devices WHERE id=$1",
            [f.device.id],
          )
        ).rows[0].enabled,
      ).toBe(false);
      await mobilePushNotificationService.unregisterDevice(f.b, next);
      expect(
        (
          await dbPool.query(
            "SELECT user_id,enabled FROM mobile_push_devices WHERE push_token=$1",
            [next],
          )
        ).rows[0],
      ).toMatchObject({ user_id: f.a.id, enabled: true });
    });
    it("rejects a delayed registration after session revocation without reclaiming the current device", async () => {
      const f = await fixture();
      await mobilePushNotificationService.registerDevice(f.a, {
        pushToken: `ExpoPushToken[current${f.installationId.replaceAll("-", "")}]`,
        platform: "android",
        installationId: f.installationId,
      });
      await dbPool.query(
        "UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE id=$1",
        [f.b.sessionId],
      );
      await expect(
        mobilePushNotificationService.registerDevice(f.b, {
          pushToken: `ExpoPushToken[stale${f.installationId.replaceAll("-", "")}]`,
          platform: "android",
          installationId: f.installationId,
        }),
      ).rejects.toMatchObject({ code: "PUSH_SESSION_ENDED" });
      const current = (
        await dbPool.query(
          "SELECT user_id FROM mobile_push_devices WHERE installation_id=$1 AND enabled",
          [f.installationId],
        )
      ).rows;
      expect(current).toEqual([{ user_id: f.a.id }]);
    });
    it("retries only an explicit rate rejection with the same durable delivery identity", async () => {
      const f = await fixture();
      await deliverMobilePush(f.item, {
        send: async () => ({
          status: "error",
          details: { error: "MessageRateExceeded" },
        }),
        receipts: async () => ({}),
      });
      const row = (
        await dbPool.query(
          "SELECT id,state FROM mobile_push_deliveries WHERE outbox_id=$1",
          [f.item.id],
        )
      ).rows[0];
      expect(row.state).toBe("queued");
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET next_attempt_at=clock_timestamp()-INTERVAL '1 second' WHERE id=$1",
        [row.id],
      );
      await dbPool.query(
        "UPDATE mobile_push_outbox SET status='sending',lease_until=clock_timestamp()+INTERVAL '2 minutes' WHERE id=$1",
        [f.item.id],
      );
      await deliverMobilePush(f.item, accepted());
      expect(
        (
          await dbPool.query(
            "SELECT id,state,attempt_count FROM mobile_push_deliveries WHERE outbox_id=$1",
            [f.item.id],
          )
        ).rows[0],
      ).toMatchObject({ id: row.id, state: "accepted", attempt_count: 2 });
    });
  },
);
