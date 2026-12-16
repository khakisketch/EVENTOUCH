-- Rejected desk scans (W02-C). A rejected scan rolls its transaction back, so
-- nothing recorded it. This table is written in a separate transaction AFTER
-- the rollback; it never feeds the success counts (those come from the
-- workspace checks). No ticket text, token or contact detail is stored.
-- participant_id is nulled when the participant is erased. Retention is
-- undecided: nothing deletes rows here automatically.

CREATE TABLE checkin_attempts (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  desk_id text NOT NULL DEFAULT '',
  desk_name text NOT NULL DEFAULT '',
  actor_id text,
  action text,
  result_code text NOT NULL,
  participant_id text,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX checkin_attempts_event_idx ON checkin_attempts (event_id, at DESC);
CREATE INDEX checkin_attempts_participant_idx ON checkin_attempts (event_id, participant_id);
