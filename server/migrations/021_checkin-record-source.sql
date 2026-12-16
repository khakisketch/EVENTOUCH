-- Additive: where a check-in record came from and which desk it was at, by name.
--
-- desk_name keeps the desk's name next to the record, so deleting a desk (a soft
-- delete in the workspace) never leaves a history row without a readable place.
-- source / import_batch_id mark rows registered from a file (check.import-apply).
-- Existing rows keep NULL / '' and read exactly as before.

ALTER TABLE checkin_records ADD COLUMN IF NOT EXISTS desk_name text NOT NULL DEFAULT '';
ALTER TABLE checkin_records ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE checkin_records ADD COLUMN IF NOT EXISTS import_batch_id text;
