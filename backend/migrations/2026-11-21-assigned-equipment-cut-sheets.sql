CREATE TABLE IF NOT EXISTS project_assigned_equipment_cut_sheets (
  project_id BIGINT UNSIGNED NOT NULL,
  assignee ENUM('contractor','installer') NOT NULL,
  items JSON NOT NULL,
  updated_by BIGINT UNSIGNED,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id,assignee),
  CONSTRAINT fk_assigned_cut_sheet_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_assigned_cut_sheet_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);
