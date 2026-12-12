ALTER TABLE mobile_push_outbox DROP CONSTRAINT mobile_push_outbox_status_check;
ALTER TABLE mobile_push_outbox ADD CONSTRAINT mobile_push_outbox_status_check CHECK(status IN ('queued','sending','accepted','delivered','failed','cancelled','unknown'));
ALTER TABLE mobile_push_outbox ADD COLUMN lease_id UUID;
ALTER TABLE mobile_push_outbox ADD COLUMN lease_until TIMESTAMPTZ;
CREATE TABLE mobile_push_deliveries (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), outbox_id UUID NOT NULL REFERENCES mobile_push_outbox(id),
 notification_id UUID NOT NULL REFERENCES user_notifications(id), device_id UUID NOT NULL REFERENCES mobile_push_devices(id),
 user_id TEXT NOT NULL REFERENCES app_users(id), state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','sending','accepted','delivered','error','unknown','cancelled')),
 ticket_id TEXT UNIQUE, expires_at TIMESTAMPTZ NOT NULL, lease_id UUID, lease_until TIMESTAMPTZ,
 attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 error_code TEXT, receipt_checked_at TIMESTAMPTZ, next_receipt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()+INTERVAL '15 seconds',
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), UNIQUE(outbox_id,device_id)
);
CREATE INDEX mobile_push_receipts_due ON mobile_push_deliveries(next_receipt_at) WHERE state='accepted';
CREATE TABLE mobile_push_device_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), notification_id UUID NOT NULL REFERENCES user_notifications(id),
 user_id TEXT NOT NULL REFERENCES app_users(id), installation_id TEXT NOT NULL, event TEXT NOT NULL CHECK(event IN ('received','opened')),
 observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), UNIQUE(notification_id,user_id,installation_id,event)
);
CREATE TRIGGER mobile_push_device_events_immutable BEFORE UPDATE OR DELETE ON mobile_push_device_events FOR EACH ROW EXECUTE FUNCTION network_append_only();
