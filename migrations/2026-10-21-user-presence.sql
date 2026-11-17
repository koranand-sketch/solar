-- Run once on databases that already use the field workflow migration.
ALTER TABLE users
  ADD COLUMN last_seen_at DATETIME NULL AFTER is_active;
