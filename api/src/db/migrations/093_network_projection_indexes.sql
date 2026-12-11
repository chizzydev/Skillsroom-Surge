CREATE INDEX network_shortages_campaign ON network_shortages(campaign_id,detected_at);
CREATE INDEX network_shortages_due ON network_shortages(next_dispatch_at,id);
CREATE INDEX network_market_latest ON network_market_observations(observed_at DESC);
CREATE INDEX network_treasury_latest ON network_treasury_observations(observed_at DESC);
CREATE INDEX network_audit_entity ON network_lifecycle_audit(entity_type,entity_id,sequence);
CREATE INDEX network_audit_room ON network_lifecycle_audit((details->>'match_room_id'),sequence);
CREATE INDEX network_review_latest ON network_trust_reviews(finding_id,created_at DESC);
