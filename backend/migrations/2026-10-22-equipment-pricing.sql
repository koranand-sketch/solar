CREATE TABLE IF NOT EXISTS equipment_catalog (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  equipment_name VARCHAR(200) NOT NULL,
  unit_name VARCHAR(40) NOT NULL DEFAULT 'ชิ้น',
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_equipment_active (is_active,equipment_name)
);

CREATE TABLE IF NOT EXISTS project_equipment (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  equipment_id BIGINT UNSIGNED NULL,
  equipment_name VARCHAR(200) NOT NULL,
  unit_name VARCHAR(40) NOT NULL DEFAULT 'ชิ้น',
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_project_equipment (project_id,equipment_id),
  CONSTRAINT fk_project_equipment_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_project_equipment_catalog FOREIGN KEY (equipment_id) REFERENCES equipment_catalog(id) ON DELETE SET NULL
);
