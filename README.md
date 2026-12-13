# Solar Inspection System

เว็บแอปสำหรับตรวจสอบงานติดตั้งโซลาร์เซลล์ ใช้ Node.js + Express + MySQL, responsive UI, แนบรูปหลักฐานแยกตามรายการ และส่งออกรายงาน PDF

## ฟังก์ชันในชุดเริ่มต้น
- หน้าติดตามสถานะเป็นตารางเช็กลิสต์งานลูกค้า พร้อมกำหนดวันและเวลานัดติดตั้งและ Commissioning เพิ่มหมายเหตุ และกดบันทึกแยกตามโครงการ
- หัวข้อย่อยสำหรับเลือกโครงการเพื่อเปิดงานสำรวจหน้างาน BOQ ตรวจสอบอุปกรณ์ หรือใบตัดสต็อกอุปกรณ์ได้โดยตรง
- เมนู BOQ มีเมนูย่อย “ผู้ติดตั้ง” และ “ผู้รับเหมา” สำหรับเปิดรายการ BOQ ในแต่ละส่วน โดยรายการงานก่อสร้างเริ่มต้นอยู่ในส่วนผู้รับเหมา และรายการส่วนอื่นอยู่ในส่วนผู้ติดตั้ง สามารถเพิ่ม แก้ไข ลบ และบันทึก BOQ ได้ตามโครงการ
- หน้า BOQ สามารถสร้างไฟล์ PDF จากข้อมูลที่บันทึกล่าสุด โดยจัดเป็นตารางคอลัมน์วันที่ หมวดหมู่ ลำดับ รายการวัสดุ/อุปกรณ์ จำนวน หน่วย และหมายเหตุ รวมช่องวันที่และหมวดหมู่ตามกลุ่ม และเริ่มลำดับใหม่ในแต่ละหมวด
- วงจรลูกค้าตั้งแต่บันทึกข้อมูลติดต่อ/ค่าไฟ สำรวจ BOQ เสนอราคา รับมัดจำ นัดติดตั้ง ส่งมอบ เรียกเก็บยอดคงเหลือ และติดตามใบอนุญาต
- เมื่อผู้ดูแลรับรองโครงการ โครงการจะถูกย้ายออกจากรายการโครงการและรายการติดตามงานที่ยังดำเนินการ ไปแสดงในเมนู “งานเสร็จสิ้น”
- บันทึกผลประหยัดไฟเดือนแรกและรายปี พร้อมปฏิทินนัดติดตั้ง Commissioning รายงาน และล้างแผงตลอดช่วงรับประกัน 3 ปี
- เพิ่มนัดหมายทั่วไปจากหน้าปฏิทินได้โดยตรง โดยไม่ต้องกรอกหน้าติดตามสถานะโครงการ และเลือกผูกกับโครงการได้ตามต้องการ
- สร้าง PDF ฉบับร่างสำหรับใบเสนอราคา ใบแจ้งชำระ เอกสารส่งมอบ ข้อมูลประกอบคำขอไฟฟ้า และรายงานบริการ
- เข้าสู่ระบบด้วย JWT และแยกสิทธิ์ `admin` / `field_worker`
- ผู้ใช้เปิดหน้าโปรไฟล์ของตนเองเพื่อแก้ไขชื่อ อีเมล รูป และรหัสผ่าน โดยต้องยืนยันรหัสผ่านปัจจุบันก่อนเปลี่ยนอีเมลหรือรหัสผ่าน
- Dashboard สรุปจำนวนโครงการและผลตรวจ
- Admin สร้างโครงการและเพิ่มผู้ใช้งาน
- สร้างรายการตรวจเริ่มต้นให้อัตโนมัติเมื่อสร้างโครงการ
- Admin เพิ่มหมวดหมู่และรายการตรวจ
- Admin ตรวจรับและบันทึก ผ่าน / ไม่ผ่าน / ไม่เกี่ยวข้อง / ยังไม่ตรวจ พร้อมหมายเหตุ
- แนบรูป JPG/PNG/WEBP แยกตามรายการและอัปโหลดไป Google Drive (สูงสุด 8 รูปต่อครั้ง, 8 MB ต่อรูป)
- ดาวน์โหลดรายงาน PDF
- Audit log สำหรับเหตุการณ์หลัก

> รายการตรวจใน `backend/schema.sql` เป็นตัวอย่างตั้งต้นเท่านั้น ต้องตรวจทานกับแบบตรวจสอบของบริษัท คู่มือผู้ผลิต และมาตรฐานที่โครงการใช้งานก่อนใช้จริง

## ความต้องการ
- Node.js 22 ขึ้นไป (ตรงกับ Docker image)
- MySQL 8.x หรือ MariaDB รุ่นที่รองรับ
- npm

## ติดตั้งแบบ Local
1. ติดตั้ง Node.js และ MySQL
2. สร้างฐานข้อมูล/ตาราง/ข้อมูล checklist โดย import `backend/schema.sql` ผ่าน MySQL Workbench หรือ phpMyAdmin
3. คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่าการเชื่อมต่อฐานข้อมูลและ `JWT_SECRET` ที่สุ่มยาวอย่างน้อย 32 ตัวอักษร
4. ติดตั้ง dependencies:
   ```bash
   npm ci
   ```
5. สร้างบัญชี Admin:
   ```bash
   node backend/scripts/create-admin.js "ชื่อผู้ดูแล" admin@example.com "รหัสผ่านอย่างน้อย10ตัว"
   ```
6. เริ่มระบบ:
   ```bash
   npm --prefix backend start
   ```
7. เปิด `http://localhost:3000` และเข้าสู่ระบบด้วยบัญชีที่สร้างไว้

## การตั้งค่า .env ตัวอย่าง
```env
PORT=3000
JWT_SECRET=ใส่ค่าสุ่มยาวและไม่ซ้ำ
DB_HOST=localhost
DB_PORT=3306
DB_USER=solar_user
DB_PASSWORD=รหัสผ่านฐานข้อมูล
DB_NAME=solar_inspection
UPLOAD_DIR=uploads
```

ตัวแปรเสริม (ไม่บังคับ): `APP_TIMEZONE` (ค่าเริ่มต้น `Asia/Bangkok` ใช้กับวันที่ใน PDF), `TRUST_PROXY` (ตั้งเมื่อรันหลัง reverse proxy เพื่อให้ระบบกันเดารหัสผ่านและ audit log เห็น IP จริง เช่น `1`), `CORS_ORIGIN` (รายชื่อโดเมนที่อนุญาตเรียก API ข้ามเว็บ ค่าเริ่มต้นคือไม่เปิด CORS เพราะหน้าเว็บอยู่โดเมนเดียวกับ API), `PDF_FONT_THAI` / `PDF_FONT_THAI_BOLD` / `PDF_FONT_LATIN` / `PDF_FONT_LATIN_BOLD` (พาธฟอนต์ PDF กรณีระบบหาไม่เจอ หรือวางไฟล์ `NotoSansThai-*.ttf` ไว้ใน `backend/fonts/`)

ระบบจะไม่เริ่มทำงานถ้าไม่ได้ตั้ง `JWT_SECRET` และใน production (`NODE_ENV=production`) จะปฏิเสธ secret ที่สั้นกว่า 32 ตัวอักษรหรือยังเป็นค่าตัวอย่าง

เมื่อรันบน Vercel ระบบใช้ `/tmp/uploads` สำหรับไฟล์ชั่วคราว ซึ่งอาจถูกลบเมื่อ function หยุดหรือเริ่ม instance ใหม่ รูปหลักฐานการตรวจรองรับการเก็บถาวรบน Google Drive เมื่อกำหนดค่าด้านล่าง ส่วนรูปโปรไฟล์และรูปสำรวจไซต์ยังใช้พื้นที่ชั่วคราว จึงอาจสูญหายเมื่อเปลี่ยน instance และไม่ควรใช้เป็นที่เก็บถาวร

## Deploy บน Vercel

ตั้งค่า Environment Variables ใน Project Settings ของ Vercel (Production และ Preview ตามต้องการ) ก่อน deploy:

- `JWT_SECRET`: สุ่มใหม่และไม่ซ้ำ อย่างน้อย 32 ตัวอักษร ห้ามใช้ค่าที่เคยส่งในแชตหรือค่าในตัวอย่าง
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: ข้อมูล MySQL ภายนอกที่ Vercel เชื่อมต่อได้ ห้ามใช้ `localhost` หรือบัญชี `root`
- `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_FOLDER_ID`: ตั้งค่าเพื่อเก็บรูปหลักฐานการตรวจใน Google Drive (รายละเอียดด้านล่าง)

Vercel โปรเจกต์นี้แยกเป็น 2 services: `app` (root `.`) เสิร์ฟหน้าเว็บจาก `public/` และ `backend` (root `backend`) ให้บริการ API โดย rewrite `/api/*` ไปที่ backend และ path อื่นไปที่ app ตามลำดับ Backend ไม่เสิร์ฟหน้าเว็บบน Vercel; API ยังคงใช้ path `/api/...` เดิมจาก browser ผ่านโดเมนเดียวกัน จึงไม่มี service binding ระหว่าง app กับ backend. ฟอนต์ PDF ภาษาไทยถูกรวมไว้ใน backend function ผ่าน `vercel.json` โปรเจกต์ต้องใช้ Node.js 22.x

Backend ไม่เรียก `app.listen()` ใน serverless runtime และทำการเชื่อมต่อ/อัปเกรดฐานข้อมูลแบบ lazy เพียงครั้งเดียวต่อ instance หากการเชื่อมต่อล้มเหลว API ตอบ HTTP 503 และลอง initialize ใหม่ในคำขอถัดไป

ฐานข้อมูลต้องมี schema พื้นฐานจาก `backend/schema.sql` ก่อน deploy ครั้งแรก และบัญชี DB ต้องได้รับสิทธิ์ที่จำเป็นต่อ migration ที่แอปรันอัตโนมัติ เมื่อเปลี่ยน schema ให้ตรวจสอบ migration และสิทธิ์ DB ก่อน deploy

ตรวจ syntax ด้วย `node --check server.js` และ `node --check backend/server.js` และตรวจ JSON config ด้วย `node -e "JSON.parse(require('fs').readFileSync('vercel.json'))"`. เมื่อตั้งค่า Environment Variables และเลือก Node.js 22.x ใน Vercel แล้ว push branch ที่เชื่อมกับ Vercel หรือกด Redeploy ในหน้า Deployments

สร้างผู้ใช้ฐานข้อมูลโดยใช้บัญชีที่มีสิทธิ์เฉพาะฐานข้อมูลนี้ แทนการใช้ root ใน production

## ตั้งค่า Google Drive สำหรับเก็บรูปหลักฐาน

ระบบรองรับการส่งรูปหลักฐานไปยัง Google Drive ผ่าน **Google Cloud Service Account** โดยผู้ดูแลต้องตั้งค่าและแชร์โฟลเดอร์ให้ Service Account ก่อนใช้งาน

1. สร้างหรือเลือกโปรเจกต์ใน Google Cloud Console และเปิดใช้งาน **Google Drive API**
2. สร้าง Service Account และสร้าง JSON key
3. สร้างโฟลเดอร์ใน Google Drive แล้วแชร์ให้กับอีเมล Service Account โดยให้สิทธิ์ Editor
4. ใส่ค่าใน `.env` โดยใส่ JSON ทั้งก้อนเป็นบรรทัดเดียว:
   ```env
   GOOGLE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"...","private_key_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n","client_email":"...","client_id":"...","token_uri":"https://oauth2.googleapis.com/token"}
   GOOGLE_DRIVE_FOLDER_ID=ใส่ไอดีโฟลเดอร์จาก URL ของ Google Drive
   ```
   ห้ามอัปโหลด `.env` หรือ JSON key ขึ้น Git และห้ามส่ง key ให้ผู้อื่น
5. รีสตาร์ตแอป หลังจากนั้นรูปหลักฐานที่อัปโหลดจะถูกส่งไป Drive และบันทึก `drive_file_id` / `drive_web_view_link` ใน MySQL

รูปไม่จำเป็นต้องตั้งเป็นสาธารณะ ผู้ที่เปิดดูต้องมีสิทธิ์เข้าถึงไฟล์ใน Drive

## รันด้วย Docker
```bash
cp .env.example .env   # แก้รหัสผ่านและ JWT_SECRET
docker compose up -d --build
docker compose exec app node scripts/create-admin.js "ชื่อผู้ดูแล" admin@example.com "รหัสผ่านอย่างน้อย10ตัว"
```
- เอกสารการเงินและเอกสารประกอบคำขอจากระบบเป็นฉบับร่าง ไม่ใช่ใบกำกับภาษีหรือแบบฟอร์มราชการ ต้องตรวจสอบข้อมูลบริษัท เงื่อนไข และแบบฟอร์มล่าสุดก่อนส่งใช้งานจริง
- ฐานข้อมูลเปิดพอร์ต `127.0.0.1:3307` เฉพาะเครื่องเซิร์ฟเวอร์ (ลบ `127.0.0.1:` ใน `docker-compose.yml` หากต้องเชื่อมต่อจากเครื่องอื่น)
- Image มี health check ที่ `/api/health` และปิดตัวอย่างปลอดภัยเมื่อสั่ง `docker compose stop`
- รูปที่อัปโหลดเก็บใน volume `uploads_data` อย่าลืม backup

### อัปเกรดฐานข้อมูลเดิม
เมื่อเริ่มระบบ ระบบจะเพิ่มคอลัมน์ที่ขาด (`users.approval_status`, `users.last_seen_at`, `projects.site_*`, `inspection_photos.drive_*`) และสร้างตารางข้อมูลวงจรโครงการ (`project_lifecycle`) และ BOQ (`project_boqs`) ให้อัตโนมัติ หากต้องการทำเอง ให้รันครั้งเดียว:
```sql
ALTER TABLE inspection_photos
  ADD COLUMN drive_file_id VARCHAR(255) NULL,
  ADD COLUMN drive_web_view_link TEXT NULL;
```
หากยังไม่ได้สร้างฐานข้อมูล ให้ import `backend/schema.sql` ฉบับนี้แทน

## API หลัก
| Method | Endpoint | สิทธิ์ | หน้าที่ |
|---|---|---|---|
| POST | `/api/auth/login` | Public | เข้าสู่ระบบ |
| GET | `/api/dashboard` | Login | สรุปผล |
| GET | `/api/projects` | Login | รายการโครงการ |
| POST | `/api/projects` | Admin | สร้างโครงการ |
| GET | `/api/projects/:id` | Login | รายการตรวจและรูป |
| GET/PUT | `/api/projects/:id/lifecycle` | Admin | ดู/บันทึกข้อมูลลูกค้า BOQ การชำระเงิน และงานรับประกัน |
| GET/PUT | `/api/projects/:id/boq` | Admin/Field worker | ดู/บันทึกรายการวัสดุและอุปกรณ์ BOQ แยกตามโครงการ |
| GET | `/api/projects/:id/lifecycle/documents/:kind.pdf` | Admin | สร้างเอกสารโครงการฉบับร่าง |
| GET | `/api/service-calendar` | Admin | ดูกำหนดติดตั้ง รายงาน และล้างแผง |
| PUT | `/api/inspections/:id` | Login | บันทึกผลตรวจ |
| POST | `/api/inspections/:id/photos` | Login | อัปโหลดรูป |
| GET | `/api/projects/:id/report.pdf` | Login | ดาวน์โหลด PDF |
| GET/POST | `/api/categories` | Login/Admin | ดู/เพิ่มหมวดหมู่ |
| POST | `/api/items` | Admin | เพิ่มรายการตรวจ |
| GET/POST | `/api/users` | Admin | ดู/เพิ่มผู้ใช้ |

## โครงสร้างไฟล์
```text
solar-inspection-system/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── backend/
│   ├── fonts/
│   ├── migrations/
│   ├── scripts/
│   ├── tests/
│   ├── uploads/
│   ├── package.json
│   ├── package-lock.json
│   ├── schema.sql
│   └── server.js
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── docker-compose.yml
├── Dockerfile
├── server.js          # Vercel entrypoint
└── README.md
```

## ความปลอดภัยที่มีในระบบ
- โทเคนถูกตรวจกับฐานข้อมูลทุกคำขอ: ผู้ใช้ที่ถูกลบหรือปิดบัญชีจะหมดสิทธิ์ทันที (ไม่ต้องรอโทเคนหมดอายุ 8 ชั่วโมง)
- จำกัดการเดารหัสผ่าน: ผิดเกิน 8 ครั้งต่ออีเมล/IP ภายใน 15 นาทีจะถูกบล็อกชั่วคราว (HTTP 429) และบันทึก `LOGIN_FAILED` ใน audit log; จำกัดการสมัครสมาชิก 10 ครั้งต่อ IP ต่อชั่วโมง (ตัวนับเก็บในหน่วยความจำของโปรเซส)
- ตรวจไฟล์ภาพจาก file signature จริง (JPG/PNG/WEBP) ไม่เชื่อ MIME จากผู้ใช้ และไฟล์รูปถูกเสิร์ฟผ่าน API ที่ตรวจสิทธิ์เท่านั้น ไม่ใช่ static
- ผู้ลงพื้นที่ส่งงานซ้ำไม่ได้เมื่อโครงการอยู่ในสถานะรอตรวจรับหรือรับรองแล้ว

## ก่อนนำขึ้นใช้งานจริง
- ใช้ HTTPS (เช่น reverse proxy) และตั้ง `TRUST_PROXY`, เปลี่ยน JWT secret, ตั้ง `CORS_ORIGIN` เฉพาะเมื่อมีเว็บอื่นเรียก API
- ตั้งค่า backup ฐานข้อมูลและโฟลเดอร์ uploads
- ผู้ลงพื้นที่เปิดดูและบันทึกข้อมูลได้เฉพาะโครงการที่ได้รับมอบหมายหรือเป็นผู้รับผิดชอบในโครงการนั้น ผู้ดูแลระบบเข้าถึงได้ทุกโครงการ
- Container ยังรันด้วยผู้ใช้ root เพื่อให้เขียน volume `uploads_data` เดิมได้ หากต้องการเข้มงวดขึ้น ให้เปลี่ยนเจ้าของโฟลเดอร์ uploads แล้วเพิ่ม `USER node` ใน Dockerfile
- ตรวจทานรายการตรวจใน `backend/schema.sql` กับแบบตรวจของบริษัทก่อนใช้จริง

## ทดสอบระบบ
`backend/tests/smoke.js` เป็นชุดทดสอบแบบ end-to-end (145 รายการ) ต้องมีฐานข้อมูลทดสอบที่สร้างจาก `backend/schema.sql` และเซิร์ฟเวอร์ที่รันอยู่ ดูตัวอย่างการรันใน `backend/tests/run.sh` สคริปต์ดังกล่าวจะลบฐานข้อมูล `solar_inspection` ก่อนทดสอบ ห้ามรันกับฐานข้อมูล production
