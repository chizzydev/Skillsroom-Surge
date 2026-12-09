ALTER TABLE chat_messages
  DROP CONSTRAINT IF EXISTS chat_messages_body_length_check;

ALTER TABLE chat_messages
  ADD CONSTRAINT chat_messages_body_length_check
  CHECK (char_length(body) BETWEEN 0 AND 5000);

ALTER TABLE chat_message_edits
  DROP CONSTRAINT IF EXISTS chat_message_edits_previous_body_length_check;

ALTER TABLE chat_message_edits
  ADD CONSTRAINT chat_message_edits_previous_body_length_check
  CHECK (char_length(previous_body) BETWEEN 1 AND 5000);
