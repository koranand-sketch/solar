-- Run once on existing databases before deploying the updated server.
ALTER TABLE users
  MODIFY role ENUM('admin','inspector','field_worker') NOT NULL DEFAULT 'field_worker';

ALTER TABLE projects
  ADD COLUMN workflow_status ENUM('unassigned','assigned','in_progress','submitted','changes_requested','approved') NOT NULL DEFAULT 'unassigned' AFTER status,
  ADD COLUMN assigned_worker_id BIGINT UNSIGNED NULL AFTER workflow_status,
  ADD COLUMN review_note TEXT NULL AFTER assigned_worker_id,
  ADD CONSTRAINT fk_project_worker FOREIGN KEY (assigned_worker_id) REFERENCES users(id) ON DELETE SET NULL;

-- Existing inspector accounts remain reviewers. Create field_worker accounts via the admin UI.
