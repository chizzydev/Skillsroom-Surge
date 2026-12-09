UPDATE match_rulesets
SET rules = COALESCE(rules, '{}'::jsonb) || jsonb_build_object(
  'room_issue_rules',
  jsonb_build_object(
    'late_opponent',
    jsonb_build_object(
      'title', 'Late opponent',
      'body', 'Give the opponent 10 minutes after both entries are confirmed unless the room or event says otherwise. Keep lobby or chat proof of your attempts to start.'
    ),
    'no_show',
    jsonb_build_object(
      'title', 'No-show',
      'body', 'If a player does not appear after the wait window, the present player should save lobby or chat proof. Skillsroom can award the present player or void and refund when proof is unclear.'
    ),
    'disconnect',
    jsonb_build_object(
      'title', 'Disconnect',
      'body', 'Pause or replay only when both players agree. If there is no agreement, save proof and Skillsroom will review the room history before deciding the result, forfeit, or refund path.'
    ),
    'timeout',
    jsonb_build_object(
      'title', 'Timeout',
      'body', 'When a result response or required action passes its deadline, Skillsroom can decide from saved proof, timestamps, and room activity.'
    ),
    'unverifiable_proof',
    jsonb_build_object(
      'title', 'Proof unclear',
      'body', 'Proof must show the players and result clearly. Missing, edited, cropped, or unclear proof can lead to rejection, more review, or a void and refund.'
    )
  )
),
updated_at = NOW()
WHERE status = 'active';
