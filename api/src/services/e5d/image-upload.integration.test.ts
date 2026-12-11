import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
vi.mock("../mobilePushNotificationService.js", () => ({
  mobilePushNotificationService: { kick: vi.fn(), processPending: vi.fn() },
}));
vi.mock("../emailNotificationService.js", () => ({ scheduleNotificationEmails: vi.fn() }));
import request from "supertest";
import { createApp } from "../../app.js";
import { dbPool } from "../../config/db.js";
import { createDevAccessToken } from "../devAuthTokenService.js";
import { assertE5dDatabase, economicFixture } from "./fixtures.js";
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)("E5D real image upload and result submission", () => {
  beforeAll(async () => {
    await assertE5dDatabase();
    const root = path.resolve(process.env.EVIDENCE_STORAGE_ROOT ?? ".");
    if (!root.startsWith(path.resolve("../evidence/e5d/private") + path.sep))
      throw new Error("Image tests require private isolated E5D storage");
  });
  afterAll(() => dbPool.end());
  it("uploads an image, retries denied auth, opens for participants, submits without score/link, and qualifies once", async () => {
    const f = await economicFixture(),
      stranger = await economicFixture(),
      app = createApp(),
      bearer = (actor: typeof f.b) => `Bearer ${createDevAccessToken(actor)}`;
    const bytes = await readFile("../mobile/assets/images/favicon.png");
    const started = await request(app)
      .post("/evidence/uploads")
      .set("Authorization", bearer(f.b))
      .send({
        context_type: "match_room",
        context_id: f.room.id,
        mime_type: "image/png",
        byte_size: bytes.length,
        original_name: "lab-result.png",
      });
    expect(started.status).toBe(201);
    const start = started.body.data as { upload: { id: string; upload_url: string } };
    expect(
      (await request(app).put(start.upload.upload_url).set("Content-Type", "application/octet-stream").send(bytes))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .put(start.upload.upload_url)
          .set("Authorization", bearer(f.b))
          .set("Content-Type", "application/octet-stream")
          .send(bytes)
      ).status,
    ).toBe(200);
    const completed = await request(app)
      .post(`/evidence/uploads/${start.upload.id}/complete`)
      .set("Authorization", bearer(f.b))
      .send({});
    expect(completed.status).toBe(200);
    const image = (completed.body.data as { evidence: { url: string; file_name: string; sha256: string } }).evidence;
    expect(image.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(
      (await request(app).get(`/evidence/files/${image.file_name}`).set("Authorization", bearer(f.a))).status,
    ).toBe(200);
    expect(
      (await request(app).get(`/evidence/files/${image.file_name}`).set("Authorization", bearer(stranger.b))).status,
    ).toBe(403);
    const submitted = await request(app)
      .post(`/match-rooms/${f.room.id}/result-claims`)
      .set("Authorization", bearer(f.b))
      .send({
        claimed_winner_participant_id: f.participants[1].id,
        evidence: [{ evidence_type: "screenshot", uri: image.url, title: "Lab image proof" }],
      });
    expect(submitted.status).toBe(201);
    const claim = (submitted.body.data as { claim: { id: string; score_summary: unknown } }).claim;
    expect(claim.score_summary).toBe("");
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
    const respond = () =>
      request(app)
        .post(`/match-rooms/result-claims/${claim.id}/responses`)
        .set("Authorization", bearer(f.a))
        .send({ response: "agree" });
    expect((await respond()).status).toBe(201);
    expect((await respond()).status).toBe(201);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(1);
  });
  it("rejects non-image content and link-only submission without creating economic state", async () => {
    const f = await economicFixture(),
      app = createApp(),
      token = `Bearer ${createDevAccessToken(f.b)}`;
    const start = await request(app)
        .post("/evidence/uploads")
        .set("Authorization", token)
        .send({ context_type: "match_room", context_id: f.room.id, mime_type: "image/png" }),
      upload = (start.body.data as { upload: { id: string; upload_url: string } }).upload;
    await request(app)
      .put(upload.upload_url)
      .set("Authorization", token)
      .set("Content-Type", "application/octet-stream")
      .send(Buffer.from("not an image"));
    expect(
      (await request(app).post(`/evidence/uploads/${upload.id}/complete`).set("Authorization", token).send({})).status,
    ).toBe(422);
    expect(
      (
        await request(app)
          .post(`/match-rooms/${f.room.id}/result-claims`)
          .set("Authorization", token)
          .send({
            claimed_winner_participant_id: f.participants[1].id,
            evidence: [{ evidence_type: "link", uri: "https://example.invalid/only-link" }],
          })
      ).status,
    ).toBe(400);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM match_result_claims WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
  });
});
