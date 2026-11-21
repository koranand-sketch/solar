# อัปเกรดฐานข้อมูลสำหรับระบบมอบหมายงาน

ฐานข้อมูลที่สร้างไว้ก่อนหน้านี้ต้องรัน `2026-10-20-field-workflow.sql` หนึ่งครั้งก่อนเริ่มเซิร์ฟเวอร์เวอร์ชันนี้ ตัวอย่าง:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-20-field-workflow.sql
```

ผู้ดูแลระบบจัดการโครงการและตรวจรับงาน ส่วนพนักงานลงพื้นที่รับงานที่ได้รับมอบหมาย

สถานะออนไลน์/ออฟไลน์ต้องเพิ่ม `last_seen_at` ในฐานข้อมูลเดิมด้วย โดยรัน migration เพิ่ม:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-21-user-presence.sql
```

ระบบถือว่าออนไลน์เมื่อได้รับ heartbeat ภายใน 90 วินาทีล่าสุด และอัปเดตรายชื่อทุก 30 วินาที

เพิ่มพิกัดแผนที่บ้านลูกค้าในโครงการเดิมด้วย migration:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-24-project-map-location.sql
```

เพิ่มช่องเก็บลิงก์ Google Maps ในโครงการเดิมด้วย migration:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-24-project-map-url.sql
```

เพิ่มหัวข้อและหัวข้อย่อยแบบปรับเพิ่มได้ในแบบสำรวจหน้างาน แอปจะเพิ่มคอลัมน์นี้ให้อัตโนมัติเมื่อเริ่มทำงาน หากต้องการอัปเกรดก่อนเปิดแอป ให้รัน:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-24-site-survey-sections.sql
```

เพิ่มที่เก็บรูปภาพ PV Layout, Inverter Panel, Route line และรูปประจำหัวข้อย่อยในแบบสำรวจ สำหรับฐานข้อมูลเดิม (แอปจะสร้างตาราง/คอลัมน์ที่ขาดให้อัตโนมัติเมื่อเริ่มทำงานเช่นกัน):

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-24-site-survey-photos.sql
```

เพิ่มใบตัดสต็อกอุปกรณ์ของแต่ละโครงการ โดยรายการอ้างอิงจากไฟล์ PDF รายการตัด (แอปจะสร้างตารางให้อัตโนมัติเมื่อเริ่มทำงานเช่นกัน):

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-25-equipment-cut-sheets.sql
```

เพิ่มใบตัดสต็อกแยกตามผู้รับเหมาและผู้ติดตั้ง (แอปจะสร้างตารางให้อัตโนมัติเมื่อเริ่มทำงานเช่นกัน):

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-11-21-assigned-equipment-cut-sheets.sql
```

การสมัครพนักงานลงพื้นที่และการอนุมัติบัญชีต้องเพิ่มสถานะคำขอในตารางผู้ใช้ โดยบัญชีเดิมจะได้รับสถานะอนุมัติโดยอัตโนมัติ:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-21-user-approval.sql
```

นำบทบาท `inspector` ออกจากฐานข้อมูลหลังตรวจสอบว่าไม่มีบัญชีที่ใช้บทบาทนี้อยู่:

```sh
mysql -u <user> -p solar_inspection < backend/migrations/2026-10-21-remove-inspector-role.sql
```
