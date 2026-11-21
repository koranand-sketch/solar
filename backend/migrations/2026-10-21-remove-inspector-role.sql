-- Confirm there are no users with role='inspector' before applying.
ALTER TABLE users
  MODIFY COLUMN role ENUM('admin','field_worker') NOT NULL DEFAULT 'field_worker';
