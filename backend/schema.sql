CREATE DATABASE IF NOT EXISTS solar_inspection
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE solar_inspection;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','field_worker') NOT NULL DEFAULT 'field_worker',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  approval_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved',
  last_seen_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_code VARCHAR(60) NOT NULL UNIQUE,
  project_name VARCHAR(200) NOT NULL,
  customer_name VARCHAR(200),
  site_address TEXT,
  site_map_url VARCHAR(2048),
  site_latitude DECIMAL(10,7),
  site_longitude DECIMAL(10,7),
  system_capacity_kwp DECIMAL(10,2),
  start_date DATE,
  target_date DATE,
  status ENUM('draft','in_progress','completed','on_hold') NOT NULL DEFAULT 'in_progress',
  workflow_status ENUM('unassigned','assigned','in_progress','submitted','changes_requested','approved') NOT NULL DEFAULT 'unassigned',
  assigned_worker_id BIGINT UNSIGNED,
  review_note TEXT,
  created_by BIGINT UNSIGNED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_project_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_project_worker FOREIGN KEY (assigned_worker_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS project_site_surveys (project_id BIGINT UNSIGNED PRIMARY KEY,site_area VARCHAR(200),roof_type VARCHAR(150),roof_condition TEXT,shading_condition TEXT,electrical_connection TEXT,inverter_location TEXT,cable_route TEXT,notes TEXT,survey_sections JSON NULL,surveyed_by BIGINT UNSIGNED,surveyed_at DATETIME,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_survey_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_survey_user FOREIGN KEY (surveyed_by) REFERENCES users(id) ON DELETE SET NULL);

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

CREATE TABLE IF NOT EXISTS project_responsibles (project_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,first_signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,last_signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(project_id,user_id),CONSTRAINT fk_responsibles_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_responsibles_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS inspection_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(150) NOT NULL,
  description TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inspection_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category_id BIGINT UNSIGNED NOT NULL,
  item_code VARCHAR(50),
  item_name VARCHAR(255) NOT NULL,
  inspection_guidance TEXT,
  acceptance_criteria TEXT,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_item_category FOREIGN KEY (category_id) REFERENCES inspection_categories(id)
);

CREATE TABLE IF NOT EXISTS project_inspections (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  item_id BIGINT UNSIGNED NOT NULL,
  assigned_inspector_id BIGINT UNSIGNED,
  result ENUM('pending','pass','fail','na') NOT NULL DEFAULT 'pending',
  note TEXT,
  inspected_by BIGINT UNSIGNED,
  inspected_at DATETIME,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_project_item (project_id,item_id),
  CONSTRAINT fk_pi_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_pi_item FOREIGN KEY (item_id) REFERENCES inspection_items(id),
  CONSTRAINT fk_pi_assigned FOREIGN KEY (assigned_inspector_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_pi_inspector FOREIGN KEY (inspected_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS inspection_photos (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_inspection_id BIGINT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  original_name VARCHAR(255),
  mime_type VARCHAR(100),
  file_size BIGINT UNSIGNED,
  drive_file_id VARCHAR(255),
  drive_web_view_link TEXT,
  caption VARCHAR(500),
  uploaded_by BIGINT UNSIGNED,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_photo_inspection FOREIGN KEY (project_inspection_id) REFERENCES project_inspections(id) ON DELETE CASCADE,
  CONSTRAINT fk_photo_user FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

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

CREATE TABLE IF NOT EXISTS project_equipment_cut_sheets (
  project_id BIGINT UNSIGNED PRIMARY KEY,
  items JSON NOT NULL,
  updated_by BIGINT UNSIGNED,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_cut_sheet_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_cut_sheet_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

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

CREATE TABLE IF NOT EXISTS project_lifecycle (
  project_id BIGINT UNSIGNED PRIMARY KEY,
  data JSON NOT NULL,
  updated_by BIGINT UNSIGNED,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_lifecycle_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_lifecycle_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100),
  entity_id BIGINT UNSIGNED,
  details JSON,
  ip_address VARCHAR(45),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created (created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Demo checklist seed. Confirm technical criteria against the company's approved method statement
-- and applicable standards before using this list for real inspections.
INSERT INTO inspection_categories (category_name, description, sort_order) VALUES
('Mounting','โครงสร้างและอุปกรณ์ยึดแผง',1),
('Solar Modules','แผงเซลล์แสงอาทิตย์',2),
('DC Electrical','ระบบไฟฟ้ากระแสตรง',3),
('Inverter & AC','อินเวอร์เตอร์และระบบไฟฟ้ากระแสสลับ',4),
('Grounding & Safety','สายดินและความปลอดภัย',5),
('Testing & Handover','ทดสอบระบบและส่งมอบงาน',6);

INSERT INTO inspection_items (category_id,item_code,item_name,inspection_guidance,acceptance_criteria,sort_order) VALUES
(1,'MNT-001','ตรวจสอบ Mid Clamp','ตรวจตำแหน่งและความแน่นของแคลมป์ระหว่างแผง','ติดตั้งตามแบบผู้ผลิตและค่าแรงบิดที่ระบุ',1),
(1,'MNT-002','ตรวจสอบ End Clamp','ตรวจแคลมป์ปลายแถวและระยะยึด','ติดตั้งครบ แน่น และตรงตามคู่มือระบบยึด',2),
(1,'MNT-003','ตรวจสอบ Rail Clamp / Rail Splice','ตรวจจุดยึดรางและจุดต่อราง','ติดตั้งครบ ไม่มีการขยับผิดปกติ',3),
(1,'MNT-004','ตรวจสอบ L-Feet / Roof Attachment','ตรวจฐานยึดกับโครงสร้างหลังคา','ตำแหน่งและวิธียึดตรงตามแบบที่อนุมัติ',4),
(1,'MNT-005','ตรวจสอบแรงบิด (Torque)','ตรวจด้วยเครื่องมือที่เหมาะสมและบันทึกค่า','ค่าแรงบิดตรงตามคู่มือผู้ผลิต/เอกสารอนุมัติ',5),
(1,'MNT-006','ตรวจสอบการเก็บสายใต้แผง','ตรวจการยึดสาย ระยะห่างจากพื้นผิวและขอบคม','สายถูกยึด ไม่หย่อนเสี่ยงเสียหาย และไม่สัมผัสขอบคม',6),
(2,'PV-001','ตรวจสภาพแผงโซลาร์เซลล์','ตรวจรอยแตก กระจก กรอบ และกล่อง Junction Box','ไม่พบความเสียหายที่มองเห็นได้',1),
(2,'PV-002','ตรวจแนวและระยะห่างระหว่างแผง','เทียบกับแบบติดตั้ง','แนวแผงและระยะห่างสม่ำเสมอตามแบบ',2),
(2,'PV-003','ตรวจหมายเลขแผง/สตริง','เทียบหมายเลขกับแบบหรือผังสตริง','ระบุได้และตรงกับเอกสารระบบ',3),
(3,'DC-001','ตรวจขั้วต่อ MC4','ตรวจชนิดขั้วต่อ การเข้าคู่ และการล็อก','ใช้ขั้วต่อที่เข้ากันได้และล็อกสมบูรณ์ตามผู้ผลิต',1),
(3,'DC-002','ตรวจการเดินสาย DC','ตรวจการยึดสาย การป้องกัน และการแยกเส้นทาง','เป็นไปตามแบบและข้อกำหนดโครงการ',2),
(3,'DC-003','ตรวจป้ายเตือนและระบุสาย','ตรวจป้ายขั้ว/สตริงและคำเตือน','ครบ อ่านได้ และตรงตามแบบ',3),
(4,'INV-001','ตรวจตำแหน่งติดตั้ง Inverter','ตรวจระยะระบายอากาศ การยึด และสภาพแวดล้อม','ตรงตามคู่มือผู้ผลิตและแบบอนุมัติ',1),
(4,'AC-001','ตรวจตู้ AC และอุปกรณ์ป้องกัน','ตรวจเบรกเกอร์ ป้าย และการจัดสาย','ชนิด/พิกัดตรงตามแบบวิศวกรรมที่อนุมัติ',2),
(5,'SAFE-001','ตรวจระบบสายดินและ bonding','ตรวจการต่อสายดินและจุด bonding','ต่อครบและเป็นไปตามแบบ/ข้อกำหนดที่เกี่ยวข้อง',1),
(5,'SAFE-002','ตรวจความปลอดภัยหน้างาน','ตรวจ PPE ป้ายเตือนและการจัดพื้นที่','ปฏิบัติตามแผนความปลอดภัยของโครงการ',2),
(6,'TST-001','บันทึกผลทดสอบระบบ','บันทึกผลทดสอบตามแผน commissioning','มีผลทดสอบครบและผ่านเกณฑ์ที่วิศวกรอนุมัติ',1),
(6,'DOC-001','ตรวจเอกสารส่งมอบ','ตรวจแบบ as-built คู่มือและเอกสารที่กำหนด','เอกสารครบตามรายการส่งมอบโครงการ',2);
