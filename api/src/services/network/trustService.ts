import type { Queryable } from "../../db/dbTypes.js";
import { networkAudit } from "./networkDb.js";
import { networkTransaction } from "./networkDb.js";
import { requireNetworkOperator } from "./networkDb.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
export const networkTrustService = {
  async inspectClaim(
    roomId: string,
    claimId: string,
    actorId: string,
    db: Queryable,
  ) {
    const source = (
      await db.query(
        `SELECT c.owner_user_id FROM network_shortages s JOIN network_campaigns c ON c.id=s.campaign_id JOIN surge_demands d ON d.id=s.demand_id WHERE d.match_room_id=$1`,
        [roomId],
      )
    ).rows[0];
    if (!source) return;
    const findings: Array<{
      code: string;
      explanation: string;
      evidence: object;
    }> = [];
    const proofs = (
      await db.query(
        `SELECT e.uri,p.sha256,p.context_id,p.uploaded_by_user_id FROM match_evidence_items e LEFT JOIN network_uploaded_proofs p ON p.uri=e.uri WHERE e.result_claim_id=$1 AND e.evidence_type='screenshot'`,
        [claimId],
      )
    ).rows;
    for (const sha of [
      ...new Set(proofs.map((p) => p.sha256).filter(Boolean)),
    ].sort())
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-proof:' || $1::text,0))",
        [sha],
      );
    const pair = (
      await db.query(
        "SELECT string_agg(user_id,':' ORDER BY user_id) pair FROM match_participants WHERE match_room_id=$1 AND participant_status='joined'",
        [roomId],
      )
    ).rows[0].pair;
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('network-pair:' || $1::text,0))",
      [pair],
    );
    if (
      !proofs.some(
        (p) =>
          p.sha256 &&
          p.context_id === roomId &&
          p.uploaded_by_user_id === actorId,
      )
    )
      findings.push({
        code: "unverified_upload",
        explanation:
          "A mandatory image is not an owned, server-recorded upload for this match.",
        evidence: { claim_id: claimId },
      });
    for (const proof of proofs.filter((p) => p.sha256)) {
      const reused = (
        await db.query(
          `SELECT DISTINCT e.match_room_id FROM network_uploaded_proofs p JOIN match_evidence_items e ON e.uri=p.uri WHERE p.sha256=$1 AND e.match_room_id<>$2`,
          [proof.sha256, roomId],
        )
      ).rows;
      if (reused.length)
        findings.push({
          code: "proof_reuse",
          explanation:
            "The same uploaded image bytes were used as evidence in another match. Human review is required.",
          evidence: {
            sha256: proof.sha256,
            other_rooms: reused.map((r) => r.match_room_id),
          },
        });
    }
    const timing = (
      await db.query(
        "SELECT id,accepted_at FROM surge_offers WHERE demand_id IN (SELECT id FROM surge_demands WHERE match_room_id=$1) AND status='accepted' AND accepted_at>clock_timestamp()-INTERVAL '15 seconds'",
        [roomId],
      )
    ).rows[0];
    if (timing)
      findings.push({
        code: "impossible_timing",
        explanation:
          "A result was submitted within 15 seconds of match acceptance. This is a review threshold, not proof of wrongdoing.",
        evidence: { accepted_at: timing.accepted_at, minimum_seconds: 15 },
      });
    const pairs = (
      await db.query(
        `SELECT q.match_room_id FROM surge_participation_qualifications q WHERE q.status='qualified' AND q.created_at>clock_timestamp()-INTERVAL '24 hours' AND q.match_room_id<>$1
   AND (SELECT ARRAY_AGG(user_id ORDER BY user_id) FROM match_participants WHERE match_room_id=q.match_room_id AND participant_status='joined')=
       (SELECT ARRAY_AGG(user_id ORDER BY user_id) FROM match_participants WHERE match_room_id=$1 AND participant_status='joined')`,
        [roomId],
      )
    ).rows;
    if (pairs.length >= 3)
      findings.push({
        code: "repeated_pair",
        explanation:
          "This pair already qualified at least three rescues in 24 hours. Reward review is required.",
        evidence: {
          prior_qualifications: pairs.map((p) => p.match_room_id),
          threshold: 3,
          window_hours: 24,
        },
      });
    const cycling = (
      await db.query(
        "SELECT user_id,COUNT(*)::int n FROM network_wallet_identities WHERE user_id IN (SELECT user_id FROM match_participants WHERE match_room_id=$1 AND participant_status='joined') AND linked_at>clock_timestamp()-INTERVAL '24 hours' GROUP BY user_id HAVING COUNT(*)>3",
        [roomId],
      )
    ).rows;
    if (cycling.length)
      findings.push({
        code: "wallet_cycling",
        explanation:
          "A participant linked more than three wallets within 24 hours. Review account and wallet provenance.",
        evidence: { accounts: cycling, threshold: 3, window_hours: 24 },
      });
    const shared = (
      await db.query(
        `SELECT DISTINCT i.wallet_address FROM network_wallet_identities i JOIN match_participants p ON p.user_id=i.user_id WHERE p.match_room_id=$1 GROUP BY i.wallet_address HAVING COUNT(DISTINCT i.user_id)>1`,
        [roomId],
      )
    ).rows;
    if (shared.length)
      findings.push({
        code: "shared_wallet_history",
        explanation:
          "Opponents have linked the same signing wallet over time. Review is required before economic qualification.",
        evidence: { wallets: shared.map((w) => w.wallet_address) },
      });
    const accounts = (
      await db.query(
        `SELECT wallet_address,COUNT(DISTINCT user_id)::int accounts FROM network_wallet_identities WHERE linked_at>clock_timestamp()-INTERVAL '24 hours' AND wallet_address IN
    (SELECT wallet_address FROM network_wallet_identities WHERE user_id IN (SELECT user_id FROM match_participants WHERE match_room_id=$1 AND participant_status='joined')) GROUP BY wallet_address HAVING COUNT(DISTINCT user_id)>3`,
        [roomId],
      )
    ).rows;
    if (accounts.length)
      findings.push({
        code: "rapid_account_cycling",
        explanation:
          "A participant wallet linked more than three Skillsroom accounts in 24 hours. Reward review is required.",
        evidence: { wallets: accounts, threshold: 3, window_hours: 24 },
      });
    for (const finding of findings) {
      const row = (
        await db.query(
          "INSERT INTO network_trust_findings(match_room_id,code,explanation,evidence) VALUES($1,$2,$3,$4) ON CONFLICT(match_room_id,code) DO NOTHING RETURNING id",
          [
            roomId,
            finding.code,
            finding.explanation,
            JSON.stringify(finding.evidence),
          ],
        )
      ).rows[0];
      if (row)
        await networkAudit(db, {
          event: "trust.review_required",
          type: "trust_finding",
          id: row.id,
          to: "review_required",
          details: { room_id: roomId, ...finding },
        });
    }
    const reviewed = (
      await db.query(
        `SELECT f.code,(SELECT r.decision FROM network_trust_reviews r WHERE r.finding_id=f.id ORDER BY r.created_at DESC,r.id DESC LIMIT 1) decision FROM network_trust_findings f WHERE f.match_room_id=$1`,
        [roomId],
      )
    ).rows;
    const unresolved = findings.filter(
      (f) => !reviewed.some((r) => r.code === f.code && r.decision === "allow"),
    );
    if (unresolved.length)
      await db.query(
        `INSERT INTO room_moderation_holds(match_room_id,reason,severity,created_by_user_id,metadata)
   VALUES($1,$2,'high',$3,$4) ON CONFLICT(match_room_id) WHERE status='active' DO NOTHING`,
        [
          roomId,
          `Network review: ${unresolved.map((f) => f.code).join(", ")}`,
          source.owner_user_id,
          JSON.stringify({
            network_trust: true,
            claim_id: claimId,
            codes: unresolved.map((f) => f.code),
          }),
        ],
      );
  },
  async inspectEntitlement(id: string, db: Queryable) {
    const q = (
      await db.query(
        `SELECT q.match_room_id,q.result_claim_id,c.claimant_user_id FROM surge_participation_qualifications q JOIN surge_reward_entitlements e ON e.qualification_id=q.id JOIN match_result_claims c ON c.id=q.result_claim_id WHERE e.id=$1`,
        [id],
      )
    ).rows[0];
    if (q)
      await networkTrustService.inspectClaim(
        q.match_room_id,
        q.result_claim_id,
        q.claimant_user_id,
        db,
      );
  },
  async review(
    findingId: string,
    decision: "allow" | "deny",
    reason: string,
    requestKey: string,
    actor: AuthenticatedUser,
  ) {
    await requireNetworkOperator(actor);
    return networkTransaction(async (db) => {
      const f = (
        await db.query("SELECT * FROM network_trust_findings WHERE id=$1", [
          findingId,
        ])
      ).rows[0];
      if (!f)
        throw new AppError(
          "Trust finding was not found.",
          404,
          "NETWORK_FINDING_NOT_FOUND",
        );
      if (f.code === "unverified_upload" && decision === "allow")
        throw new AppError(
          "Supply a real owned image; this requirement cannot be waived.",
          409,
          "NETWORK_IMAGE_NOT_WAIVABLE",
        );
      const qs = (
        await db.query(
          "SELECT id FROM surge_participation_qualifications WHERE match_room_id=$1 ORDER BY id",
          [f.match_room_id],
        )
      ).rows;
      for (const q of qs)
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('surge-economic:' || $1::text,0))",
          [q.id],
        );
      const previous = (
        await db.query(
          "SELECT * FROM network_trust_reviews WHERE request_key=$1",
          [requestKey],
        )
      ).rows[0];
      if (previous) {
        if (
          previous.finding_id !== findingId ||
          previous.decision !== decision ||
          previous.reason !== reason
        )
          throw new AppError(
            "Review request reference conflicts.",
            409,
            "NETWORK_IDEMPOTENCY_CONFLICT",
          );
        return previous;
      }
      const review = (
        await db.query(
          "INSERT INTO network_trust_reviews(finding_id,actor_user_id,decision,reason,request_key) VALUES($1,$2,$3,$4,$5) RETURNING *",
          [findingId, actor.id, decision, reason, requestKey],
        )
      ).rows[0];
      const unresolved = (
        await db.query(
          `SELECT 1 FROM network_trust_findings f WHERE f.match_room_id=$1 AND COALESCE((SELECT r.decision FROM network_trust_reviews r WHERE r.finding_id=f.id ORDER BY r.created_at DESC,r.id DESC LIMIT 1),'deny')<>'allow'`,
          [f.match_room_id],
        )
      ).rowCount;
      if (!unresolved)
        await db.query(
          "UPDATE room_moderation_holds SET status='released',released_by_user_id=$2,released_at=clock_timestamp(),release_note=$3,updated_at=clock_timestamp() WHERE match_room_id=$1 AND status='active' AND metadata->>'network_trust'='true'",
          [f.match_room_id, actor.id, reason],
        );
      await networkAudit(db, {
        event: "trust.reviewed",
        type: "trust_finding",
        id: findingId,
        actor,
        to: decision,
        request: requestKey,
        details: { review_id: review.id, reason, room_id: f.match_room_id },
      });
      return review;
    });
  },
};
