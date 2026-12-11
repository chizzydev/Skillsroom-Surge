CREATE TABLE network_commands (
 request_key TEXT PRIMARY KEY, actor_user_id TEXT NOT NULL REFERENCES app_users(id),
 entity_id UUID NOT NULL REFERENCES network_campaigns(id), action TEXT NOT NULL,
 result JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER network_command_immutable BEFORE UPDATE OR DELETE ON network_commands FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE OR REPLACE VIEW network_campaign_liabilities AS
SELECT c.id,c.budget_microusd,
 c.budget_microusd-COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state NOT IN ('released','completed_free')),0)::bigint available_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='offered'),0)::bigint reserved_offer_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='accepted'),0)::bigint contingent_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='qualified'),0)::bigint qualified_unquoted_microusd,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='quoted'),0)::bigint quoted_lamports,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='pending'),0)::bigint pending_lamports,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='paid'),0)::bigint paid_microusd,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='paid'),0)::bigint paid_lamports,
 COALESCE(SUM(r.fee_reserve_lamports) FILTER(WHERE r.state NOT IN ('paid','released','completed_free')),0)::bigint fee_bootstrap_reserve_lamports,
 COUNT(r.id) FILTER(WHERE r.state NOT IN ('paid','released','completed_free'))::int concurrent_obligations,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='quoted'),0)::bigint quoted_reference_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='pending'),0)::bigint pending_reference_microusd
FROM network_campaigns c LEFT JOIN network_reservations r ON r.campaign_id=c.id GROUP BY c.id;
