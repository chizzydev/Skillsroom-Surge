-- Previously sending rows had no lease. Let the new fenced worker recover them.
UPDATE mobile_push_outbox SET lease_until=clock_timestamp()-INTERVAL '1 second'
 WHERE status='sending' AND lease_until IS NULL;
