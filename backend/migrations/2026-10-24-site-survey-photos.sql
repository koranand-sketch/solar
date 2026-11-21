CREATE TABLE IF NOT EXISTS project_site_survey_photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  section_key VARCHAR(40) NOT NULL,
  item_id VARCHAR(64) NOT NULL DEFAULT '',
  file_name VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  file_size INT UNSIGNED NOT NULL,
  uploaded_by BIGINT UNSIGNED,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_survey_photos_project_section(project_id,section_key),
  INDEX idx_survey_photos_project_item(project_id,item_id),
  CONSTRAINT fk_survey_photo_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_survey_photo_user FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);
