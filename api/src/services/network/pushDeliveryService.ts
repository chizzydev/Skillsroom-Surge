import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import { env } from "../../config/env.js";
import type { MobilePushOutboxItem } from "../../types/domain.js";
import { communityQueries } from "../../db/queries/communityQueries.js";
type Ticket = {
  status: "ok" | "error";
  id?: string;
  details?: { error?: string };
};
export type PushGateway = {
  send: (message: object) => Promise<Ticket>;
  receipts: (ids: string[]) => Promise<Record<string, Ticket>>;
};
async function expo<T>(path: string, body: object): Promise<T> {
  const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(env.EXPO_PUSH_ACCESS_TOKEN
        ? { authorization: `Bearer ${env.EXPO_PUSH_ACCESS_TOKEN}` }
        : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error(`EXPO_HTTP_${response.status}`);
  return (await response.json()) as T;
}
export const expoPushGateway: PushGateway = {
  async send(message) {
    const r = await expo<{ data?: Ticket[] }>("send", [message]);
    if (!r.data?.[0]) throw Error("EXPO_TICKET_MISSING");
    return r.data[0];
  },
  async receipts(ids) {
    const r = await expo<{ data?: Record<string, Ticket> }>("getReceipts", {
      ids,
    });
    return r.data ?? {};
  },
};
async function finish(
  item: MobilePushOutboxItem,
  status: string,
  reason: string | null = null,
) {
  await dbPool.query(
    `UPDATE mobile_push_outbox SET status=$3,last_error=$4,delivered_at=CASE WHEN $3='delivered' THEN clock_timestamp() ELSE delivered_at END,
  lease_until=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2::uuid`,
    [item.id, item.lease_id, status, reason],
  );
}
async function currentOffer(item: MobilePushOutboxItem) {
  if (!item.notification_type?.startsWith("surge")) return null;
  const id = item.notification_metadata?.offer_id;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  return (
    (
      await dbPool.query(
        `SELECT o.id,o.expires_at FROM surge_offers o JOIN surge_demands d ON d.id=o.demand_id
 JOIN match_challenges ch ON ch.id=d.match_challenge_id JOIN match_rooms m ON m.id=d.match_room_id
 JOIN app_users u ON u.id=o.recipient_user_id LEFT JOIN surge_ready_windows rw ON rw.id=o.ready_window_id
 WHERE o.id=$1 AND o.recipient_user_id=$2 AND o.status IN ('delivered','viewed','created') AND o.expires_at>clock_timestamp()
 AND d.status='open' AND ch.status='open' AND m.status='open' AND (ch.expires_at IS NULL OR ch.expires_at>clock_timestamp())
 AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned')
 AND (o.ready_window_id IS NULL OR (rw.status='ready' AND rw.starts_at<=clock_timestamp() AND rw.expires_at>clock_timestamp()))`,
        [id, item.user_id],
      )
    ).rows[0] ?? false
  );
}
export async function deliverMobilePush(
  item: MobilePushOutboxItem,
  gateway: PushGateway = expoPushGateway,
) {
  const offer = await currentOffer(item);
  if (offer === false) {
    await finish(
      item,
      "cancelled",
      "The exact offer is expired, filled or unavailable.",
    );
    return;
  }
  const devices = await communityQueries.listMobilePushDevicesForUser(
    item.user_id,
  );
  if (!devices.length) {
    await finish(item, "cancelled", "No active device is registered.");
    return;
  }
  const expiry = offer
    ? new Date(offer.expires_at)
    : new Date(Date.now() + 3600000);
  for (const device of devices) {
    await dbPool.query(
      `INSERT INTO mobile_push_deliveries(outbox_id,notification_id,device_id,user_id,expires_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT(outbox_id,device_id) DO NOTHING`,
      [item.id, item.notification_id, device.id, item.user_id, expiry],
    );
    // A dead worker may have sent before losing the response. Preserve uncertainty; never blindly resend.
    await dbPool.query(
      `UPDATE mobile_push_deliveries SET state='unknown',error_code='SEND_OUTCOME_UNKNOWN',updated_at=clock_timestamp() WHERE outbox_id=$1 AND device_id=$2 AND state='sending' AND lease_until<clock_timestamp()`,
      [item.id, device.id],
    );
    const lease = randomUUID();
    const delivery = (
      await dbPool.query(
        `UPDATE mobile_push_deliveries p SET state='sending',lease_id=$3,lease_until=clock_timestamp()+INTERVAL '1 minute',attempt_count=attempt_count+1,updated_at=clock_timestamp()
   WHERE p.outbox_id=$1 AND p.device_id=$2 AND p.state='queued' AND p.next_attempt_at<=clock_timestamp() AND p.attempt_count<3 AND EXISTS(SELECT 1 FROM mobile_push_outbox o WHERE o.id=p.outbox_id AND o.lease_id=$4::uuid AND o.lease_until>clock_timestamp())
   AND EXISTS(SELECT 1 FROM mobile_push_devices d WHERE d.id=p.device_id AND d.user_id=p.user_id AND d.enabled) RETURNING p.*`,
        [item.id, device.id, lease, item.lease_id],
      )
    ).rows[0];
    if (!delivery) continue;
    const stillCurrent = await currentOffer(item);
    if (stillCurrent === false || expiry.getTime() <= Date.now()) {
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET state='cancelled',error_code='OFFER_ENDED' WHERE id=$1 AND lease_id=$2",
        [delivery.id, lease],
      );
      continue;
    }
    try {
      const ticket = await gateway.send({
        to: device.push_token,
        title: item.title ?? "Skillsroom Surge",
        body: item.body ?? "A compatible match needs you.",
        priority: "high",
        channelId: "skillsroom-updates",
        expiration: Math.floor(expiry.getTime() / 1000),
        data: {
          notification_id: item.notification_id,
          recipient_user_id: item.user_id,
          notification_type: item.notification_type,
          match_room_id: item.match_room_id,
          source: "skillsroom",
          metadata: {
            ...item.notification_metadata,
            ...(offer
              ? { offer_id: offer.id, expires_at: expiry.toISOString() }
              : {}),
            environment: "devnet",
            version: 1,
          },
        },
      });
      if (ticket.status === "ok" && ticket.id) {
        await dbPool.query(
          "UPDATE mobile_push_deliveries SET state='accepted',ticket_id=$3,lease_until=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2",
          [delivery.id, lease, ticket.id],
        );
      } else {
        const code = ticket.details?.error ?? "PROVIDER_REJECTED";
        await dbPool.query(
          "UPDATE mobile_push_deliveries SET state=CASE WHEN $3='MessageRateExceeded' AND attempt_count<3 THEN 'queued' ELSE 'error' END,next_attempt_at=clock_timestamp()+INTERVAL '1 minute',error_code=$3,lease_until=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2",
          [delivery.id, lease, code],
        );
        if (code === "DeviceNotRegistered")
          await communityQueries.disableMobilePushToken(device.push_token);
      }
    } catch {
      await dbPool.query(
        "UPDATE mobile_push_deliveries SET state='unknown',error_code='SEND_OUTCOME_UNKNOWN',lease_until=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2",
        [delivery.id, lease],
      );
    }
  }
  const states = (
    await dbPool.query(
      "SELECT state FROM mobile_push_deliveries WHERE outbox_id=$1",
      [item.id],
    )
  ).rows.map((r) => r.state);
  if (states.includes("queued")) {
    await dbPool.query(
      "UPDATE mobile_push_outbox SET status='failed',next_attempt_at=clock_timestamp()+INTERVAL '1 minute',lease_until=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2::uuid",
      [item.id, item.lease_id],
    );
  } else
    await finish(
      item,
      states.includes("accepted")
        ? "accepted"
        : states.includes("delivered")
          ? "delivered"
          : states.some((s) => s === "unknown" || s === "sending")
            ? "unknown"
            : "cancelled",
    );
}
export async function reconcileMobilePushReceipts(
  gateway: PushGateway = expoPushGateway,
) {
  const due = (
    await dbPool.query(
      "SELECT id,ticket_id,device_id,outbox_id,created_at FROM mobile_push_deliveries WHERE state='accepted' AND next_receipt_at<=clock_timestamp() ORDER BY next_receipt_at LIMIT 100",
    )
  ).rows;
  if (!due.length) return { checked: 0 };
  const receipts = await gateway.receipts(due.map((r) => r.ticket_id));
  for (const row of due) {
    const receipt = receipts[row.ticket_id];
    if (!receipt) {
      await dbPool.query(
        `UPDATE mobile_push_deliveries SET next_receipt_at=clock_timestamp()+INTERVAL '1 minute',receipt_checked_at=clock_timestamp(),
   state=CASE WHEN created_at<clock_timestamp()-INTERVAL '24 hours' THEN 'unknown' ELSE state END WHERE id=$1 AND state='accepted'`,
        [row.id],
      );
      continue;
    }
    const code = receipt.details?.error ?? null;
    // An ok Expo receipt proves FCM/APNs handoff, not device presentation. Device events stay separate.
    await dbPool.query(
      "UPDATE mobile_push_deliveries SET state=$2,error_code=$3,receipt_checked_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND state='accepted'",
      [row.id, receipt.status === "ok" ? "delivered" : "error", code],
    );
    if (code === "DeviceNotRegistered")
      await dbPool.query(
        "UPDATE mobile_push_devices SET enabled=false,disabled_at=clock_timestamp() WHERE id=$1",
        [row.device_id],
      );
    await dbPool.query(
      `UPDATE mobile_push_outbox o SET status=CASE WHEN EXISTS(SELECT 1 FROM mobile_push_deliveries d WHERE d.outbox_id=o.id AND d.state='delivered') THEN 'delivered'
   WHEN EXISTS(SELECT 1 FROM mobile_push_deliveries d WHERE d.outbox_id=o.id AND d.state='accepted') THEN 'accepted' ELSE 'unknown' END,
   delivered_at=CASE WHEN $2 THEN clock_timestamp() ELSE delivered_at END,updated_at=clock_timestamp() WHERE id=$1 AND status IN ('accepted','unknown','delivered')`,
      [row.outbox_id, receipt.status === "ok"],
    );
  }
  return { checked: due.length };
}
