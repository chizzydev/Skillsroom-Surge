-- Preserve original-room check-ins; a replacement room needs its own real check-in.
ALTER TABLE tournament_match_check_ins DROP CONSTRAINT tournament_match_check_ins_tournament_match_id_user_id_key;
ALTER TABLE tournament_match_check_ins ADD CONSTRAINT tournament_checkin_room_user UNIQUE(tournament_match_id,user_id,match_room_id);
