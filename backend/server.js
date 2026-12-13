const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const PDFDocument = require('pdfkit');
const mysql = require('mysql2/promise');
const { drive: createDriveClient } = require('@googleapis/drive');
const { GoogleAuth } = require('google-auth-library');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_SERVERLESS = Boolean(process.env.VERCEL);
const uploadDir = process.env.VERCEL
  ? path.join(os.tmpdir(), 'uploads')
  : path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, 'uploads'));
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Bangkok';
const JWT_ALGORITHM = 'HS256';
const EDITABLE_WORKFLOW = ['unassigned', 'assigned', 'in_progress', 'changes_requested'];

/* ---------- configuration checks ---------- */
const jwtSecret = process.env.JWT_SECRET || '';
const jwtSecretIsWeak = jwtSecret.length < 32 || /^replace_this|^change_this|^your_secret/i.test(jwtSecret);
if (!jwtSecret && !IS_SERVERLESS) {
  console.error('FATAL: JWT_SECRET is not set. Add a long random secret to .env (see .env.example).');
  process.exit(1);
}
if (jwtSecretIsWeak) {
  const message = 'JWT_SECRET is too short or still the example placeholder. Use a random value of at least 32 characters.';
  if (IS_PRODUCTION && !IS_SERVERLESS) { console.error(`FATAL: ${message}`); process.exit(1); }
  console.warn(`WARNING: ${message}`);
}
fs.mkdirSync(uploadDir, { recursive: true });
if (process.env.TRUST_PROXY) {
  const value = String(process.env.TRUST_PROXY).trim();
  app.set('trust proxy', /^true$/i.test(value) ? true : /^false$/i.test(value) ? false : /^\d+$/.test(value) ? Number(value) : value);
}

/* ---------- PDF fonts ---------- */
// Thai text needs a Thai-capable TrueType font. Paths are tried in order, so the same code works in the
// Alpine Docker image, on Debian/Ubuntu, on Windows and with a custom font via PDF_FONT_* variables or ./fonts.
function firstExistingFile(candidates) {
  return candidates.filter(Boolean).find(file => { try { return fs.statSync(file).isFile(); } catch { return false; } }) || null;
}
const pdfFonts = (() => {
  const fontsDir = path.join(__dirname, 'fonts');
  const thaiRegular = firstExistingFile([
    process.env.PDF_FONT_THAI, path.join(fontsDir, 'NotoSansThai-Regular.ttf'),
    '/usr/share/fonts/noto/NotoSansThai-Regular.ttf', '/usr/share/fonts/truetype/noto/NotoSansThai-Regular.ttf',
    'C:\\Windows\\Fonts\\tahoma.ttf', 'C:\\Windows\\Fonts\\LeelawUI.ttf', '/Library/Fonts/Tahoma.ttf'
  ]);
  const thaiBold = firstExistingFile([
    process.env.PDF_FONT_THAI_BOLD, path.join(fontsDir, 'NotoSansThai-Bold.ttf'),
    '/usr/share/fonts/noto/NotoSansThai-Bold.ttf', '/usr/share/fonts/truetype/noto/NotoSansThai-Bold.ttf',
    'C:\\Windows\\Fonts\\tahomabd.ttf', 'C:\\Windows\\Fonts\\LeelaUIb.ttf', '/Library/Fonts/Tahoma Bold.ttf'
  ]) || thaiRegular;
  const latinRegular = firstExistingFile([
    process.env.PDF_FONT_LATIN, path.join(fontsDir, 'NotoSans-Regular.ttf'),
    '/usr/share/fonts/noto/NotoSans-Regular.ttf', '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
    'C:\\Windows\\Fonts\\arial.ttf'
  ]) || thaiRegular || 'Helvetica';
  const latinBold = firstExistingFile([
    process.env.PDF_FONT_LATIN_BOLD, path.join(fontsDir, 'NotoSans-Bold.ttf'),
    '/usr/share/fonts/noto/NotoSans-Bold.ttf', '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf'
  ]) || thaiBold || (latinRegular === 'Helvetica' ? 'Helvetica-Bold' : latinRegular);
  if (!thaiRegular) console.warn('WARNING: No Thai font found for PDF export; Thai text will not render. Set PDF_FONT_THAI / PDF_FONT_THAI_BOLD or put NotoSansThai-*.ttf in ./fonts');
  return {
    thai: { regular: thaiRegular || latinRegular, bold: thaiBold || latinBold },
    latin: { regular: latinRegular, bold: latinBold }
  };
})();
const THAI_CHAR = /[\u0E00-\u0E7F]/u;
const THAI_RUNS = /[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+/gu;
const splitThaiRuns = value => String(value ?? '').match(THAI_RUNS) || [''];
const pdfFontFor = (text, bold = false) => (THAI_CHAR.test(text) ? pdfFonts.thai : pdfFonts.latin)[bold ? 'bold' : 'regular'];
const formatPdfDate = (value = new Date()) => new Date(value).toLocaleDateString('th-TH', { timeZone: APP_TIMEZONE });

function writePdfText(doc, value, options = {}) {
  const runs = splitThaiRuns(value);
  runs.forEach((run, index) => {
    doc.font(pdfFontFor(run)).text(run, {...options,continued:index<runs.length-1});
  });
}
// Build the whole PDF in memory first so a failure results in a clean 500 instead of a half-written response.
function createPdf(options) {
  const doc = new PDFDocument(options), chunks = [];
  doc.on('data', chunk => chunks.push(chunk));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  done.catch(() => {});
  return { doc, done };
}
async function sendPdf(res, filename, { doc, done }) {
  doc.end();
  const buffer = await done;
  const fallbackFilename = filename.replace(/[^\x20-\x7E]|["\\]/g, '_').replace(/[\r\n]/g, '_');
  const encodedFilename = encodeURIComponent(filename).replace(/['()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodedFilename}`);
  res.setHeader('Content-Length', buffer.length);
  res.end(buffer);
}

/* ---------- database ---------- */
const dbHost = process.env.DB_HOST || (IS_PRODUCTION ? 'database-host-not-configured' : 'localhost');
const dbPort = Number(process.env.DB_PORT || 3306);
const pool = mysql.createPool({
  host: dbHost, port: dbPort,
  user: process.env.DB_USER || (IS_PRODUCTION ? 'database-user-not-configured' : 'root'),
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'solar_inspection',
  waitForConnections: true, connectionLimit: IS_SERVERLESS ? 2 : 10, queueLimit: 0,
  connectTimeout: IS_SERVERLESS ? 5000 : 10000, enableKeepAlive: true
});
let databaseReadyPromise = null;

/* ---------- Google Drive ---------- */
function isDriveConfigured() {
  return Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON && process.env.GOOGLE_DRIVE_FOLDER_ID);
}
let driveClient = null, driveClientSource = '';
function getDriveClient() {
  if (!isDriveConfigured()) {
    throw new Error('ยังไม่ได้ตั้งค่า Google Drive: ตรวจสอบ GOOGLE_SERVICE_ACCOUNT_JSON และ GOOGLE_DRIVE_FOLDER_ID ใน .env');
  }
  const source = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (driveClient && driveClientSource === source) return driveClient;
  const credentials = JSON.parse(source);
  const auth = new GoogleAuth({credentials, scopes:['https://www.googleapis.com/auth/drive.file']});
  driveClient = createDriveClient({version:'v3',auth});
  driveClientSource = source;
  return driveClient;
}
async function uploadPhotoToDrive(file) {
  const drive = getDriveClient();
  const response = await drive.files.create({
    requestBody:{name:file.originalname.replace(/[\\/]/g,'_'),mimeType:file.mimetype,parents:[process.env.GOOGLE_DRIVE_FOLDER_ID]},
    media:{mimeType:file.mimetype,body:fs.createReadStream(file.path)},
    fields:'id,name,mimeType,webViewLink'
  });
  return response.data;
}

/* ---------- middleware ---------- */
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:']
    }
  }
}));
// The web app is served from the same origin as the API, so CORS is only enabled when origins are listed explicitly.
if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean) }));
}
app.use(express.json({ limit: '1mb' }));
if (!IS_SERVERLESS) app.use(express.static(path.join(__dirname, '..', 'public')));

/* ---------- brute-force protection (in memory, per process) ---------- */
function createAttemptLimiter(windowMs) {
  const entries = new Map();
  setInterval(() => { const now = Date.now(); for (const [key, entry] of entries) if (entry.resetAt <= now) entries.delete(key); }, Math.min(windowMs, 60000)).unref();
  return {
    retryAfterMs(key, max) { const entry = entries.get(key); return entry && entry.resetAt > Date.now() && entry.count >= max ? entry.resetAt - Date.now() : 0; },
    hit(key) {
      const now = Date.now(), entry = entries.get(key);
      if (!entry || entry.resetAt <= now) { if (entries.size > 50000) entries.clear(); entries.set(key, { count: 1, resetAt: now + windowMs }); }
      else entry.count++;
    },
    reset(key) { entries.delete(key); }
  };
}
const loginLimiter = createAttemptLimiter(15 * 60 * 1000);
const LOGIN_MAX_PER_ACCOUNT = 8, LOGIN_MAX_PER_IP = 60;
const registerLimiter = createAttemptLimiter(60 * 60 * 1000);
const REGISTER_MAX_PER_IP = 10;
// Compared against when the e-mail is unknown, so response time does not reveal which accounts exist.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('timing-equalisation', 12);

async function audit(userId, action, entityType, entityId, details, req) {
  try {
    await pool.execute(
      'INSERT INTO audit_logs (user_id,action,entity_type,entity_id,details,ip_address) VALUES (?,?,?,?,?,?)',
      [userId || null, action, entityType || null, entityId || null, JSON.stringify(details || {}), req.ip]
    );
  } catch (e) { console.error('Audit log failed:', e.message); }
}
// Verifies the token AND that the account still exists and is active, so deleting/disabling a user takes effect immediately.
async function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' });
  let payload;
  try { payload = jwt.verify(token, jwtSecret, { algorithms: [JWT_ALGORITHM] }); }
  catch { return res.status(401).json({ error: 'เซสชันหมดอายุหรือโทเคนไม่ถูกต้อง' }); }
  try {
    const [rows] = await pool.execute('SELECT id,full_name,email,role,is_active,profile_image FROM users WHERE id=? LIMIT 1', [payload.id]);
    const account = rows[0];
    if (!account || !account.is_active) return res.status(401).json({ error: 'เซสชันหมดอายุหรือบัญชีนี้ถูกปิดใช้งาน' });
    req.user = { id: account.id, name: account.full_name, email: account.email, role: account.role, profileImage: account.profile_image };
    next();
  } catch (error) { next(error); }
}
function allow(...roles) {
  return (req, res, next) => roles.includes(req.user.role)
    ? next() : res.status(403).json({ error: 'ไม่มีสิทธิ์เข้าถึงรายการนี้' });
}
async function canAccessProject(user, projectId, db=pool) {
  if(user.role==='admin'){
    const [rows]=await db.execute('SELECT id FROM projects WHERE id=?',[projectId]);
    return rows.length>0;
  }
  if(user.role!=='field_worker')return false;
  const [rows]=await db.execute(`SELECT p.id FROM projects p
    WHERE p.id=? AND (p.assigned_worker_id=? OR EXISTS(
      SELECT 1 FROM project_responsibles pr WHERE pr.project_id=p.id AND pr.user_id=?
    ))`,[projectId,user.id,user.id]);
  return rows.length > 0;
}
const canWorkOnProject = canAccessProject;

/* ---------- uploads ---------- */
const imageExtensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
// Multer/busboy decode multipart file names as latin1, which turns Thai names into mojibake. Re-decode as UTF-8.
function decodeUploadName(name) {
  const value = String(name || '');
  if (/[^\u0000-\u00ff]/.test(value)) return value;
  const decoded = Buffer.from(value, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? value : decoded;
}
function detectImageType(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, head, 0, 12, 0);
    if (bytesRead >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
    if (bytesRead >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (bytesRead >= 12 && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
    return null;
  } catch { return null; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
const discardUploadedFiles = files => (files || []).forEach(file => fs.unlink(file.path, () => {}));
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, uploadDir),
  filename: (_, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${imageExtensions[file.mimetype] || ''}`)
});
const upload = multer({
  storage, limits: { fileSize: 8 * 1024 * 1024, files: 8, fields: 20, fieldSize: 16 * 1024 },
  fileFilter: (_, file, cb) => {
    file.originalname = decodeUploadName(file.originalname);
    Object.hasOwn(imageExtensions, file.mimetype) ? cb(null, true) : cb(new Error('รองรับเฉพาะ JPG, PNG หรือ WEBP'));
  }
});
// The browser-supplied MIME type is not trustworthy, so confirm the real file signature after upload.
const verifyImageUploads = (req, res, next) => {
  const files = req.files || (req.file ? [req.file] : []);
  for (const file of files) {
    const detected = detectImageType(file.path);
    if (!detected) {
      discardUploadedFiles(files);
      return res.status(400).json({ error: 'ไฟล์ที่อัปโหลดไม่ใช่รูปภาพ JPG, PNG หรือ WEBP ที่ถูกต้อง' });
    }
    file.mimetype = detected;
    if(req.file===file) {
      const filename=`${path.parse(file.filename).name}${imageExtensions[detected]}`;
      const normalizedPath=path.join(uploadDir,filename);
      if(normalizedPath!==file.path){fs.renameSync(file.path,normalizedPath);file.path=normalizedPath;file.filename=filename}
    }
  }
  next();
};
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
function getDeploymentConfigurationError() {
  if (!IS_SERVERLESS && !IS_PRODUCTION) return null;
  const missing = [];
  if (!jwtSecret) missing.push('JWT_SECRET');
  else if (jwtSecretIsWeak) missing.push('a strong JWT_SECRET (at least 32 characters)');
  if (!process.env.DB_HOST) missing.push('DB_HOST');
  if (!process.env.DB_PORT || !Number.isInteger(dbPort) || dbPort < 1 || dbPort > 65535) missing.push('a valid DB_PORT');
  if (!process.env.DB_USER) missing.push('DB_USER');
  else if (process.env.DB_USER.toLowerCase() === 'root') missing.push('a non-root DB_USER');
  if (!process.env.DB_PASSWORD) missing.push('DB_PASSWORD');
  if (!process.env.DB_NAME) missing.push('DB_NAME');
  if (/^(localhost|127(?:\.\d{1,3}){3}|::1)$/i.test(dbHost)) missing.push('a remotely reachable DB_HOST (not localhost)');
  return missing.length ? `Missing or invalid deployment configuration: ${missing.join(', ')}` : null;
}
const deploymentConfigurationError = getDeploymentConfigurationError();
if (deploymentConfigurationError) console.error(deploymentConfigurationError);
app.use('/api', (req,res,next) => {
  if (deploymentConfigurationError) {
    return res.status(503).json({error:'การตั้งค่าเซิร์ฟเวอร์ไม่ครบถ้วน กรุณาตรวจสอบ Environment Variables ที่จำเป็น'});
  }
  initializeDatabase().then(() => next()).catch(error => {
    console.error('Database initialization failed:',error.code || error.message);
    if (!res.headersSent) res.status(503).json({error:'ฐานข้อมูลยังไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง'});
  });
});
const equipmentCutSheetItemIds = new Set([
  'box','pull_box','kbjq_panel','kbss_switchboard','circuit_breaker_kA','circuit_breaker_kA_2',
  'breaker_A_1','breaker_A_2','cv_cable_1','cv_cable_2','red_dc_cable','ac_cable','lan_cable',
  'mc4','wireway','shallow_channel','plastic_trunking','white_conduit','white_corrugated_conduit',
  'crab_clamp','connector','straight_coupler','threaded_coupler','flex_conduit',
  'flex_conduit_connector','conduit_clamp','emt_conduit','imc_conduit','rail_4_8m','mid_clamp',
  'end_clamp','rail_splice','grounding_lug','grounding_clip','pantile','hanger_bolt','l_feet',
  'seam_clamp','cable_clip'
]);
const projectBoqTemplate = [
  { id: 'solar-module-650', category: 'อุปกรณ์หลัก/ Equipment', item: 'แผงโซลาร์เซลล์ LR7-72HVH-650M Hi-MO 10 (11 พาเลท เศษ 8 แผง)', quantity: '', unit: 'แผง', note: '' },
  { id: 'solar-optimizer', category: 'อุปกรณ์หลัก/ Equipment', item: 'And Solar Optimizer', quantity: '', unit: 'ตัว', note: '' },
  { id: 'transmitter-lan-wifi', category: 'อุปกรณ์หลัก/ Equipment', item: 'Transmitter LAN+WIFI', quantity: '', unit: 'ตัว', note: '' },
  { id: 'end-clamp-30mm', category: 'โครงสร้าง / Mounting', item: 'End Clamp 30 mm Kit', quantity: '', unit: 'ชุด', note: '' },
  { id: 'u-middle-clamp-30mm', category: 'โครงสร้าง / Mounting', item: 'U-Middle Clamp 30 mm', quantity: '', unit: 'ชุด', note: '' },
  { id: 'grounding-lug', category: 'โครงสร้าง / Mounting', item: 'Grounding Lug', quantity: '', unit: 'ชุด', note: '' },
  { id: 'grounding-plate', category: 'โครงสร้าง / Mounting', item: 'Grounding Plate', quantity: '', unit: 'ชิ้น', note: '' },
  { id: 'wireway-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'WIREWAY 100x100x2440 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90vi-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90VI 100x100 T = 1.2 mm .พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90vo-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90VO 100x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90hb-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90HB 100x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-ht-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING HT 100x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'end-cap-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'END CAP 100x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'hanger-support-100', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'HANGER SUPPORT 100x100 T=2.0 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'wireway-150', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'WIREWAY 150x100x2440 T=1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90vi-150', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90VI 150x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90vo-150', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90VO 150x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'fitting-90hb-150', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'FITTING 90HB 150x100 T = 1.2 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'hanger-support-150', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'HANGER SUPPORT 150x100 T=2.0 mm. พ่นสีเทาเรียบ', quantity: '', unit: 'ชิ้น(EA)', note: '' },
  { id: 'solis-inverter-50kw', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'Solis-S6-EH3P50K-H (5Y) 50KW three phase hybrid Inverter,wifi Warranty 5 Year', quantity: '', unit: 'ชิ้น(PCS)', note: '' },
  { id: 'dc-cable-red-6sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'สายไฟฟ้า DC สีแดง เบอร์ 6 Sq.mm.', quantity: '', unit: 'เมตร', note: '' },
  { id: 'dc-cable-black-6sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'สายไฟฟ้า DC สีดำ เบอร์ 6 Sq.mm.', quantity: '', unit: 'เมตร', note: '' },
  { id: 'ac-cv-cable-95sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'สายไฟฟ้า AC ชนิด CV เบอร์ 95 Sq.mm.', quantity: '', unit: 'เมตร', note: '' },
  { id: 'ground-cable-6sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'สาย Ground เบอร์ 6 Sq.mm.', quantity: '', unit: 'เมตร', note: '' },
  { id: 'breaker-3phase-100a', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'เบรกเกอร์ 3 เฟส ขนาด 100A', quantity: '', unit: 'ตัว', note: '' },
  { id: 'ground-rod-5-8', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'แท่ง Ground 5/8 นิ้ว', quantity: '', unit: 'แท่ง', note: '' },
  { id: 'steel-box-8x8', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'BOX เหล็ก ขนาด 8x8', quantity: '', unit: 'ใบ', note: '' },
  { id: 'galvanized-box-8x8', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'BOX กัลวาไนซ์ ขนาด 8x8', quantity: '', unit: 'ใบ', note: '' },
  { id: 'galvanized-box-6x6', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'BOX กัลวาไนซ์ ขนาด 6x6', quantity: '', unit: 'ใบ', note: '' },
  { id: 'galvanized-box-4x4', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'BOX กัลวาไนซ์ ขนาด 4x4', quantity: '', unit: 'ใบ', note: '' },
  { id: 'post-base-plate-6x6', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'เพลทตีนเสา ขนาด 6x6', quantity: '', unit: 'แผ่น', note: '' },
  { id: 'rack-bolt-5-5-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'น็อตยึดแร็ค 5.5 นิ้ว', quantity: '', unit: 'ตัว', note: '' },
  { id: 'rack-bolt-7-5-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'น็อตยึดแร็ค 7.5 นิ้ว', quantity: '', unit: 'ตัว', note: '' },
  { id: 'steel-post-4x4', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'เสาเหล็ก ขนาด 4x4', quantity: '', unit: 'ต้น', note: '' },
  { id: 'cobra-head-2-inch-95sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'หัวงูเห่า 2 นิ้ว / เบอร์ 95 Sq.mm.', quantity: '', unit: 'ตัว', note: '' },
  { id: 'hdpe-conduit-1-5-inch-a', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อ HDPE 1-1/2 นิ้ว', quantity: '', unit: 'เมตร', note: '' },
  { id: 'hdpe-conduit-1-5-inch-b', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อ HDPE 1-1/2 นิ้ว', quantity: '', unit: 'เมตร', note: '' },
  { id: 'hdpe-conduit-2-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อ HDPE 2 นิ้ว', quantity: '', unit: 'เมตร', note: '' },
  { id: 'wireway-4x4', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ราง Wire Way ขนาด 4x4', quantity: '', unit: 'เส้น', note: '' },
  { id: 'white-conduit-1-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อเดินสายสีขาว 1 นิ้ว', quantity: '', unit: 'ท่อน', note: '' },
  { id: 'white-conduit-2-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อเดินสายสีขาว 2 นิ้ว', quantity: '', unit: 'ท่อน', note: '' },
  { id: 'waterproof-flex-conduit-1-inch', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อ Flex กันน้ำ 1 นิ้ว', quantity: '', unit: 'เมตร', note: '' },
  { id: 'grey-conduit-25mm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ท่อเดินสายสีเทา 25 mm', quantity: '', unit: 'ท่อน', note: '' },
  { id: 'grey-crab-clamp', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'แคลมป์ก้ามปูสีเทา', quantity: '', unit: 'ตัว', note: '' },
  { id: 'four-channel-rack', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'แร็ค 4 ช่อง', quantity: '', unit: 'ชุด', note: '' },
  { id: 'pg-clamp-95sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'พีจีแคลมป์ เบอร์ 95 Sq.mm.', quantity: '', unit: 'ตัว', note: '' },
  { id: 't-clamp-95sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'แคลมป์ลูกตาล เบอร์ 95 Sq.mm.', quantity: '', unit: 'ตัว', note: '' },
  { id: 'freeform-95sqmm', category: 'อุปกรณ์เดินระบบไฟฟ้า', item: 'ฟรีฟอร์ม เบอร์ 95 Sq.mm.', quantity: '', unit: 'ตัว', note: '' },
  { id: 'asphalt', category: 'ก่อสร้าง', item: 'ยางมะตอย', quantity: '', unit: '', note: '' },
  { id: 'concrete-pit-40x40', category: 'ก่อสร้าง', item: 'บ่อปูน ขนาด 40x40', quantity: '', unit: 'บ่อ', note: '' },
  { id: 'cement', category: 'ก่อสร้าง', item: 'ปูนซีเมนต์', quantity: '', unit: '', note: '' },
  { id: 'sand', category: 'ก่อสร้าง', item: 'ทราย', quantity: '', unit: '', note: '' },
  { id: 'gravel', category: 'ก่อสร้าง', item: 'หิน', quantity: '', unit: '', note: '' }
];
const projectBoqTemplateAdditions = projectBoqTemplate.slice(20);
const projectBoqAssignee = item => ['installer','contractor'].includes(item?.assigned_to)
  ? item.assigned_to
  : item?.category === 'ก่อสร้าง' ? 'contractor' : 'installer';

app.get('/api/health', asyncRoute(async (_,res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', database: 'connected' });
}));

app.post('/api/auth/login', asyncRoute(async (req,res) => {
  const portal = req.body?.portal;
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!['field_worker','reviewer'].includes(portal)) return res.status(400).json({error:'เลือกประเภทผู้ใช้งานก่อนเข้าสู่ระบบ'});
  if (!email || !password) return res.status(400).json({error:'กรอกอีเมลและรหัสผ่าน'});
  const ipKey = `ip:${req.ip}`, accountKey = `account:${req.ip}|${email}`;
  const retryMs = Math.max(loginLimiter.retryAfterMs(ipKey, LOGIN_MAX_PER_IP), loginLimiter.retryAfterMs(accountKey, LOGIN_MAX_PER_ACCOUNT));
  if (retryMs) {
    res.set('Retry-After', String(Math.ceil(retryMs / 1000)));
    return res.status(429).json({error:`พยายามเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณาลองใหม่ในอีก ${Math.ceil(retryMs / 60000)} นาที`});
  }
  const [rows] = await pool.execute('SELECT id,full_name,email,password_hash,role,is_active,approval_status FROM users WHERE email=? LIMIT 1',[email.slice(0,190)]);
  const user = rows[0];
  const passwordOk = password.length <= 128 && await bcrypt.compare(password, user ? user.password_hash : DUMMY_PASSWORD_HASH);
  if (!user || !passwordOk) {
    loginLimiter.hit(ipKey); loginLimiter.hit(accountKey);
    await audit(user?.id,'LOGIN_FAILED','user',user?.id,{email:email.slice(0,190)},req);
    return res.status(401).json({error:'อีเมลหรือรหัสผ่านไม่ถูกต้อง'});
  }
  if (user.role==='field_worker'&&user.approval_status==='pending')
    return res.status(403).json({error:'บัญชีของคุณกำลังรอผู้ดูแลระบบอนุมัติ'});
  if (user.role==='field_worker'&&user.approval_status==='rejected')
    return res.status(403).json({error:'คำขอเข้าใช้งานของคุณไม่ได้รับอนุมัติ กรุณาติดต่อผู้ดูแลระบบ'});
  if (!user.is_active) return res.status(401).json({error:'บัญชีนี้ถูกปิดใช้งาน กรุณาติดต่อผู้ดูแลระบบ'});
  if ((portal === 'field_worker' && user.role !== 'field_worker') || (portal === 'reviewer' && user.role !== 'admin'))
    return res.status(403).json({error:'บัญชีนี้ไม่ได้รับสิทธิ์เข้าสู่ระบบในส่วนที่เลือก'});
  loginLimiter.reset(accountKey);
  const token = jwt.sign({ id:user.id, name:user.full_name, email:user.email, role:user.role },
    jwtSecret, {algorithm:JWT_ALGORITHM,expiresIn:'8h'});
  await pool.execute('UPDATE users SET last_seen_at=NOW() WHERE id=?',[user.id]);
  await audit(user.id,'LOGIN','user',user.id,{},req);
  res.json({token,user:{id:user.id,name:user.full_name,email:user.email,role:user.role}});
}));

app.post('/api/auth/register', asyncRoute(async (req,res) => {
  const registerKey=`ip:${req.ip}`;
  if (registerLimiter.retryAfterMs(registerKey,REGISTER_MAX_PER_IP))
    return res.status(429).json({error:'ส่งคำขอสมัครบ่อยเกินไป กรุณาลองใหม่ภายหลัง'});
  registerLimiter.hit(registerKey);
  const fullName=String(req.body?.full_name||'').trim();
  const email=String(req.body?.email||'').trim().toLowerCase();
  const password=String(req.body?.password||'');
  if (!fullName||fullName.length>150||!email||email.length>190||!/^\S+@\S+\.\S+$/.test(email)||password.length<10||password.length>128)
    return res.status(400).json({error:'กรอกชื่อ อีเมลให้ถูกต้อง และตั้งรหัสผ่านอย่างน้อย 10 และไม่เกิน 128 ตัวอักษร'});
  const hash=await bcrypt.hash(password,12);
  const [result]=await pool.execute(`INSERT INTO users(full_name,email,password_hash,role,is_active,approval_status)
    VALUES (?,?,?,'field_worker',FALSE,'pending')`,[fullName,email,hash]);
  res.status(201).json({id:result.insertId,message:'ส่งคำขอสมัครแล้ว กรุณารอผู้ดูแลระบบอนุมัติก่อนเข้าสู่ระบบ'});
}));

app.get('/api/auth/me', auth, (req,res) => {
  const { profileImage, ...user } = req.user;
  res.json({user:{...user,has_avatar:Boolean(profileImage)}});
});
app.get('/api/auth/profile/avatar', auth, (req,res) => {
  if (!req.user.profileImage) return res.status(404).json({error:'ยังไม่มีรูปโปรไฟล์'});
  const filename=path.basename(req.user.profileImage);
  res.set('Cache-Control','private, no-store');
  res.sendFile(path.join(uploadDir,filename),error=>{
    if(error&&!res.headersSent)res.status(error.statusCode===404?404:500).json({error:'ไม่สามารถโหลดรูปโปรไฟล์ได้'});
  });
});
app.put('/api/auth/profile', auth, upload.single('avatar'), verifyImageUploads, asyncRoute(async (req,res) => {
  const uploaded=req.file;
  const reject=(status,error)=>{if(uploaded)discardUploadedFiles([uploaded]);return res.status(status).json({error})};
  try {
    const [rows]=await pool.execute('SELECT id,full_name,email,password_hash,profile_image FROM users WHERE id=? LIMIT 1',[req.user.id]);
    const account=rows[0];
    if(!account)return reject(401,'บัญชีผู้ใช้นี้ไม่สามารถใช้งานได้');
    const fullName=String(req.body?.full_name??'').trim();
    const email=String(req.body?.email??'').trim().toLowerCase();
    const currentPassword=String(req.body?.current_password??'');
    const newPassword=String(req.body?.new_password??'');
    if(!fullName||fullName.length>150)return reject(400,'กรุณากรอกชื่อไม่เกิน 150 ตัวอักษร');
    if(!email||email.length>190||!/^\S+@\S+\.\S+$/.test(email))return reject(400,'กรุณากรอกอีเมลให้ถูกต้อง');
    if(newPassword&&(newPassword.length<10||newPassword.length>128))return reject(400,'รหัสผ่านใหม่ต้องมีความยาว 10 ถึง 128 ตัวอักษร');
    if((email!==account.email||newPassword)&&
      (!currentPassword||currentPassword.length>128||!await bcrypt.compare(currentPassword,account.password_hash)))
      return reject(400,'กรุณากรอกรหัสผ่านปัจจุบันให้ถูกต้องเพื่อเปลี่ยนอีเมลหรือรหัสผ่าน');
    const [duplicate]=await pool.execute('SELECT id FROM users WHERE email=? AND id<>? LIMIT 1',[email,req.user.id]);
    if(duplicate.length)return reject(409,'อีเมลนี้ถูกใช้งานแล้ว');
    const passwordHash=newPassword?await bcrypt.hash(newPassword,12):account.password_hash;
    const profileImage=uploaded?path.basename(uploaded.filename):account.profile_image;
    await pool.execute('UPDATE users SET full_name=?,email=?,password_hash=?,profile_image=? WHERE id=?',
      [fullName,email,passwordHash,profileImage,req.user.id]);
    if(uploaded&&account.profile_image&&account.profile_image!==profileImage) {
      const oldPath=path.join(uploadDir,path.basename(account.profile_image));
      fs.unlink(oldPath,error=>{if(error&&error.code!=='ENOENT')console.error('Old profile image cleanup failed:',error.message)});
    }
    await audit(req.user.id,'PROFILE_UPDATED','user',req.user.id,{email_changed:email!==account.email,password_changed:Boolean(newPassword),avatar_changed:Boolean(uploaded)},req);
    res.json({user:{id:req.user.id,name:fullName,email,role:req.user.role,has_avatar:Boolean(profileImage)}});
  } catch(error) {
    if(uploaded)discardUploadedFiles([uploaded]);
    throw error;
  }
}));
app.post('/api/auth/presence', auth, asyncRoute(async (req,res) => {
  await pool.execute('UPDATE users SET last_seen_at=NOW() WHERE id=? AND is_active=TRUE',[req.user.id]);
  res.sendStatus(204);
}));

app.get('/api/dashboard', auth, asyncRoute(async (req,res) => {
  const [[projectCounts]] = await pool.execute(`SELECT COUNT(*) total,
    SUM(p.status='in_progress') in_progress, SUM(p.status='completed') completed FROM projects p
    WHERE (?='admin' OR p.assigned_worker_id=? OR EXISTS(
      SELECT 1 FROM project_responsibles pr WHERE pr.project_id=p.id AND pr.user_id=?
    ))`,[req.user.role,req.user.id,req.user.id]);
  const [[checks]] = await pool.execute(`SELECT COUNT(*) total,
    SUM(pi.result='pass') passed, SUM(pi.result='fail') failed, SUM(pi.result='pending') pending,
    SUM(pi.result='na') not_applicable FROM project_inspections pi
    JOIN projects p ON p.id=pi.project_id
    WHERE (?='admin' OR p.assigned_worker_id=? OR EXISTS(
      SELECT 1 FROM project_responsibles pr WHERE pr.project_id=p.id AND pr.user_id=?
    ))`,[req.user.role,req.user.id,req.user.id]);
  res.json({projects:projectCounts, inspections:checks});
}));

app.get('/api/projects', auth, asyncRoute(async (req,res) => {
  const projectStatus=req.query.status??'active';
  if(projectStatus!==undefined&&!['active','completed'].includes(projectStatus))
    return res.status(400).json({error:'สถานะโครงการไม่ถูกต้อง'});
  const [rows] = await pool.execute(`SELECT p.*, u.full_name creator_name,
    w.full_name assigned_worker_name,
    COALESCE(JSON_UNQUOTE(JSON_EXTRACT(l.data,'$.stage')),'lead') lifecycle_stage,
    ${req.user.role==='admin'
      ? "JSON_UNQUOTE(JSON_EXTRACT(l.data,'$.customer_contact_name')) lifecycle_contact_name,JSON_UNQUOTE(JSON_EXTRACT(l.data,'$.customer_phone')) lifecycle_phone,JSON_UNQUOTE(JSON_EXTRACT(l.data,'$.monthly_consumption_kwh')) lifecycle_monthly_consumption_kwh,COALESCE(JSON_LENGTH(JSON_EXTRACT(l.data,'$.equipment')),0) lifecycle_equipment_count,"
      : 'NULL lifecycle_contact_name,NULL lifecycle_phone,NULL lifecycle_monthly_consumption_kwh,NULL lifecycle_equipment_count,'}
    (SELECT GROUP_CONCAT(DISTINCT ru.full_name ORDER BY ru.full_name SEPARATOR ', ') FROM project_responsibles pr JOIN users ru ON ru.id=pr.user_id WHERE pr.project_id=p.id) responsible_names,
    (SELECT COUNT(*) FROM project_inspections pi WHERE pi.project_id=p.id) item_count,
    (SELECT COUNT(*) FROM project_inspections pi WHERE pi.project_id=p.id AND pi.result<>'pending') checked_count
    FROM projects p LEFT JOIN users u ON u.id=p.created_by LEFT JOIN users w ON w.id=p.assigned_worker_id
    LEFT JOIN project_lifecycle l ON l.project_id=p.id
    WHERE (?='admin' OR p.assigned_worker_id=? OR EXISTS(
      SELECT 1 FROM project_responsibles pr WHERE pr.project_id=p.id AND pr.user_id=?
    ))
    AND ((?='completed' AND p.status='completed') OR (?='active' AND p.status<>'completed'))
    ORDER BY p.created_at DESC`,[req.user.role,req.user.id,req.user.id,projectStatus,projectStatus]);
  res.json(rows);
}));
const projectTrackingCheckKeys=[
  'preliminary_info','customer_contacted','survey','survey_documents','quotation','waiting_close',
  'deal','deposit_invoice','first_payment','installation','commissioning','handover','final_payment'
];
const defaultProjectTracking={
  checks:Object.fromEntries(projectTrackingCheckKeys.map(key=>[key,false])),
  installation_date:'',installation_time:'',commissioning_date:'',commissioning_time:'',note:''
};
function validateProjectTracking(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||!input.checks||typeof input.checks!=='object'||Array.isArray(input.checks))
    return 'ข้อมูลติดตามโครงการไม่ถูกต้อง';
  if(Object.keys(input.checks).length!==projectTrackingCheckKeys.length||
    projectTrackingCheckKeys.some(key=>typeof input.checks[key]!=='boolean')||
    Object.keys(input.checks).some(key=>!projectTrackingCheckKeys.includes(key)))
    return 'สถานะงานติดตามไม่ถูกต้อง';
  if(typeof input.note!=='string'||input.note.length>2000)return 'หมายเหตุต้องมีความยาวไม่เกิน 2,000 ตัวอักษร';
  const validDate=value=>{
    if(value==='')return true;
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
  };
  const validTime=value=>value===''||(typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  for(const key of ['installation_date','commissioning_date'])
    if(!validDate(input[key]))return `วันที่ ${key} ต้องอยู่ในรูปแบบ YYYY-MM-DD`;
  for(const key of ['installation_time','commissioning_time'])
    if(!validTime(input[key]))return `เวลา ${key} ต้องอยู่ในรูปแบบ HH:MM`;
  return null;
}
app.get('/api/project-tracking',auth,asyncRoute(async(req,res)=>{
  const [rows]=await pool.query(`SELECT p.id,p.project_code,p.project_name,p.customer_name,p.site_address,
    t.data tracking FROM projects p LEFT JOIN project_tracking t ON t.project_id=p.id
    WHERE p.status<>'completed' AND (?='admin' OR p.assigned_worker_id=? OR EXISTS(
      SELECT 1 FROM project_responsibles pr WHERE pr.project_id=p.id AND pr.user_id=?
    ))
    ORDER BY p.created_at DESC`,[req.user.role,req.user.id,req.user.id]);
  res.json(rows.map(row=>({...row,tracking:row.tracking?(typeof row.tracking==='string'?JSON.parse(row.tracking):row.tracking):defaultProjectTracking})));
}));
app.put('/api/projects/:id/tracking',auth,allow('admin','field_worker'),asyncRoute(async(req,res)=>{
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const error=validateProjectTracking(req.body);
  if(error)return res.status(400).json({error});
  const tracking={...req.body,checks:{...req.body.checks}};
  await pool.execute(`INSERT INTO project_tracking(project_id,data,updated_by) VALUES(?,?,?)
    ON DUPLICATE KEY UPDATE data=VALUES(data),updated_by=VALUES(updated_by)`,
  [req.params.id,JSON.stringify(tracking),req.user.id]);
  await audit(req.user.id,'UPDATE_PROJECT_TRACKING','project',req.params.id,{checks:tracking.checks,has_note:Boolean(tracking.note)},req);
  res.json({message:'บันทึกสถานะงานแล้ว',tracking});
}));
app.delete('/api/projects/:id', auth, allow('admin'), asyncRoute(async (req,res) => {
  const conn=await pool.getConnection();
  let project;
  let photoFilesToRemove=[];
  try {
    await conn.beginTransaction();
    const [rows]=await conn.execute('SELECT project_code,project_name FROM projects WHERE id=? FOR UPDATE',[req.params.id]);
    if(!rows.length){await conn.rollback();return res.status(404).json({error:'ไม่พบโครงการ'});}
    project=rows[0];
    const [surveyPhotos]=await conn.execute('SELECT file_name FROM project_site_survey_photos WHERE project_id=?',[req.params.id]);
    // Evidence photos stored locally (Drive-hosted photos have drive_file_id and are intentionally left in Drive).
    const [evidencePhotos]=await conn.execute(`SELECT ip.file_name FROM inspection_photos ip
      JOIN project_inspections pi ON pi.id=ip.project_inspection_id WHERE pi.project_id=? AND ip.drive_file_id IS NULL`,[req.params.id]);
    photoFilesToRemove=[...surveyPhotos,...evidencePhotos].map(photo=>photo.file_name);
    await conn.execute('DELETE FROM projects WHERE id=?',[req.params.id]);
    await conn.commit();
  } catch(error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  photoFilesToRemove.forEach(fileName=>fs.unlink(path.join(uploadDir,path.basename(fileName)),error=>{if(error&&error.code!=='ENOENT')console.error('Photo cleanup failed:',error.message)}));
  await audit(req.user.id,'DELETE','project',req.params.id,project,req);
  res.json({message:'ลบโครงการและข้อมูลที่เกี่ยวข้องแล้ว'});
}));
app.post('/api/projects', auth, allow('admin'), asyncRoute(async (req,res) => {
  const {project_code,project_name,customer_name,site_address,site_map_url,site_latitude,site_longitude,system_capacity_kwp,start_date,target_date}=req.body||{};
  if (!project_code || !project_name) return res.status(400).json({error:'กรอกรหัสโครงการและชื่อโครงการ'});
  const code=String(project_code).trim(),name=String(project_name).trim(),customer=String(customer_name??'').trim(),address=String(site_address??'').trim();
  if (!code||!name||code.length>60||name.length>200||customer.length>200||address.length>5000)
    return res.status(400).json({error:'รหัสโครงการต้องไม่เกิน 60 ตัวอักษร ชื่อโครงการและชื่อลูกค้าไม่เกิน 200 ตัวอักษร'});
  const capacity=system_capacity_kwp===''||system_capacity_kwp==null?null:Number(system_capacity_kwp);
  if (capacity!==null&&(!Number.isFinite(capacity)||capacity<0||capacity>99999999))
    return res.status(400).json({error:'ขนาดระบบ (kWp) ไม่ถูกต้อง'});
  const validDate=value=>value===''||value==null||(/^\d{4}-\d{2}-\d{2}$/.test(String(value))&&!Number.isNaN(Date.parse(value)));
  if (!validDate(start_date)||!validDate(target_date)) return res.status(400).json({error:'รูปแบบวันที่ต้องเป็น YYYY-MM-DD'});
  const mapUrl=String(site_map_url||'').trim();
  if(mapUrl.length>2048)return res.status(400).json({error:'ลิงก์ Google Maps ต้องมีความยาวไม่เกิน 2048 ตัวอักษร'});
  if(mapUrl){
    let parsedUrl;
    try{parsedUrl=new URL(mapUrl)}catch{return res.status(400).json({error:'กรุณากรอกลิงก์ Google Maps ที่ถูกต้อง'})}
    const hostname=parsedUrl.hostname.toLowerCase();
    const isGoogleMapsDomain=hostname==='google.com'||hostname.endsWith('.google.com');
    const isShortMapsDomain=hostname==='maps.app.goo.gl'||(hostname==='goo.gl'&&parsedUrl.pathname.toLowerCase().startsWith('/maps'));
    if(parsedUrl.protocol!=='https:'||(!isGoogleMapsDomain&&!isShortMapsDomain))
      return res.status(400).json({error:'รองรับเฉพาะลิงก์ Google Maps แบบ HTTPS'});
  }
  const latitude=site_latitude===''||site_latitude==null?null:Number(site_latitude);
  const longitude=site_longitude===''||site_longitude==null?null:Number(site_longitude);
  if ((latitude===null)!==(longitude===null) || (latitude!==null&&(!Number.isFinite(latitude)||latitude < -90||latitude > 90||!Number.isFinite(longitude)||longitude < -180||longitude > 180)))
    return res.status(400).json({error:'พิกัดแผนที่ไม่ถูกต้อง'});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.execute(`INSERT INTO projects
      (project_code,project_name,customer_name,site_address,site_map_url,site_latitude,site_longitude,system_capacity_kwp,start_date,target_date,created_by,assigned_worker_id,workflow_status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [code,name,customer||null,address||null,mapUrl||null,latitude,longitude,capacity,start_date||null,target_date||null,req.user.id,null,'unassigned']);
    await conn.execute(`INSERT INTO project_inspections (project_id,item_id)
      SELECT ?,id FROM inspection_items WHERE is_active=TRUE`,[r.insertId]);
    await conn.commit();
    await audit(req.user.id,'CREATE','project',r.insertId,{project_code:code,project_name:name},req);
    res.status(201).json({id:r.insertId,message:'สร้างโครงการและรายการตรวจแล้ว'});
  } catch(e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

app.get('/api/projects/:id', auth, asyncRoute(async (req,res) => {
  if (!(await canAccessProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [projects] = await pool.execute("SELECT p.*,w.full_name assigned_worker_name,(SELECT GROUP_CONCAT(DISTINCT ru.full_name ORDER BY ru.full_name SEPARATOR ', ') FROM project_responsibles pr JOIN users ru ON ru.id=pr.user_id WHERE pr.project_id=p.id) responsible_names FROM projects p LEFT JOIN users w ON w.id=p.assigned_worker_id WHERE p.id=?",[req.params.id]);
  if (!projects[0]) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [items] = await pool.execute(`SELECT pi.id inspection_id,pi.result,pi.note,pi.inspected_at,
    u.full_name inspector_name,c.id category_id,c.category_name,c.sort_order category_order,
    i.id item_id,i.item_code,i.item_name,i.inspection_guidance,i.acceptance_criteria,i.is_required,i.sort_order item_order
    FROM project_inspections pi JOIN inspection_items i ON i.id=pi.item_id
    JOIN inspection_categories c ON c.id=i.category_id LEFT JOIN users u ON u.id=pi.inspected_by
    WHERE pi.project_id=? ORDER BY c.sort_order,i.sort_order,i.id`,[req.params.id]);
  const ids = items.map(x=>x.inspection_id);
  let photos = [];
  if (ids.length) {
    const [p] = await pool.query(`SELECT * FROM inspection_photos WHERE project_inspection_id IN (${ids.map(()=>'?').join(',')}) ORDER BY uploaded_at`,ids);
    photos = p;
  }
  const [equipment] = req.user.role==='admin'
    ? await pool.execute('SELECT * FROM project_equipment WHERE project_id=? ORDER BY equipment_name,id',[req.params.id])
    : [[]];
  res.json({project:projects[0],equipment,items:items.map(i=>({...i,photos:photos.filter(p=>p.project_inspection_id===i.inspection_id).map(p=>({...p,url:`/api/photos/${p.id}/content`}))}))});
}));

const lifecycleStages=[
  'lead','survey','quotation','deposit','installation_scheduled','installation','handover',
  'balance_payment','utility_permit','warranty','completed'
];
const lifecycleStageLabels={
  lead:'พูดคุยลูกค้า',survey:'สำรวจหน้างาน',quotation:'เสนอราคา',deposit:'รอ/รับมัดจำ 50%',
  installation_scheduled:'นัดวันติดตั้ง',installation:'ติดตั้ง',handover:'ส่งมอบงาน',
  balance_payment:'เรียกเก็บเงินส่วนที่เหลือ',utility_permit:'ขออนุญาตการไฟฟ้า',
  warranty:'รับประกันและดูแล',completed:'ปิดงาน'
};
const defaultLifecycleData={
  stage:'lead',customer_contact_name:'',customer_phone:'',customer_email:'',utility_account_number:'',
  monthly_consumption_kwh:null,survey_summary:'',equipment:[],quote_total:null,
  quote_valid_until:'',quote_accepted_at:'',deposit_paid:false,deposit_paid_at:'',
  installation_scheduled_date:'',installation_completed_date:'',handover_date:'',
  balance_paid:false,balance_paid_at:'',utility_permit_status:'not_started',
  utility_permit_submitted_at:'',utility_permit_approved_at:'',warranty_start_date:'',
  monthly_report:null,annual_reports:[],cleanings:[]
};
const lifecycleTextLimits={
  customer_contact_name:150,customer_phone:40,customer_email:190,utility_account_number:80,survey_summary:10000,
  quote_valid_until:10,quote_accepted_at:10,deposit_paid_at:10,
  installation_scheduled_date:10,installation_completed_date:10,handover_date:10,
  balance_paid_at:10,utility_permit_submitted_at:10,utility_permit_approved_at:10,
  warranty_start_date:10
};
function validateLifecycleData(input){
  if(!input||typeof input!=='object'||Array.isArray(input))return 'ข้อมูลวงจรโครงการไม่ถูกต้อง';
  const data={...defaultLifecycleData,...input};
  if(!lifecycleStages.includes(data.stage))return 'ขั้นตอนโครงการไม่ถูกต้อง';
  for(const [key,max] of Object.entries(lifecycleTextLimits)){
    if(typeof data[key]!=='string'||data[key].length>max)return `ข้อมูล ${key} ไม่ถูกต้อง`;
  }
  if(data.customer_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.customer_email))return 'รูปแบบอีเมลลูกค้าไม่ถูกต้อง';
  for(const key of ['monthly_consumption_kwh','quote_total']){
    if(data[key]!==null&&data[key]!==''&&(!Number.isFinite(Number(data[key]))||Number(data[key])<0||Number(data[key])>999999999))
      return `ข้อมูล ${key} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`;
    data[key]=data[key]===''?null:data[key]===null?null:Number(data[key]);
  }
  for(const key of ['deposit_paid','balance_paid']){
    if(typeof data[key]!=='boolean')return `ข้อมูล ${key} ไม่ถูกต้อง`;
  }
  if(!['not_started','submitted','approved','rejected'].includes(data.utility_permit_status))
    return 'สถานะคำขออนุญาตการไฟฟ้าไม่ถูกต้อง';
  const validDate=value=>{
    if(value==='')return true;
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const parsed=new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
  };
  for(const [key] of Object.entries(lifecycleTextLimits)){
    if(key.endsWith('_date')||key.endsWith('_at')){
      if(!validDate(data[key]))return `วันที่ ${key} ต้องอยู่ในรูปแบบ YYYY-MM-DD`;
    }
  }
  if(!Array.isArray(data.equipment)||data.equipment.length>100)return 'รายการ BOQ ต้องไม่เกิน 100 รายการ';
  for(const item of data.equipment){
    if(!item||typeof item!=='object'||Array.isArray(item))return 'รูปแบบรายการ BOQ ไม่ถูกต้อง';
    if(typeof item.name!=='string'||!item.name.trim()||item.name.length>200)return 'ชื่ออุปกรณ์ต้องมีความยาวไม่เกิน 200 ตัวอักษร';
    if(!Number.isFinite(Number(item.quantity))||Number(item.quantity)<=0||Number(item.quantity)>999999999)
      return 'จำนวนในรายการ BOQ ต้องมากกว่า 0';
    for(const key of ['unit_price']){
      if(item[key]===null||item[key]===''||!Number.isFinite(Number(item[key]))||Number(item[key])<0||Number(item[key])>999999999)
        return `ข้อมูล ${key} ในรายการ BOQ ไม่ถูกต้อง`;
    }
    if(typeof item.unit!=='string'||item.unit.length>40)return 'หน่วยนับอุปกรณ์ไม่ถูกต้อง';
  }
  if(data.monthly_report!==null){
    const report=data.monthly_report;
    if(!report||typeof report!=='object'||Array.isArray(report)||!validDate(report.period_start)||!validDate(report.period_end))
      return 'ข้อมูลรายงานประหยัดไฟเดือนแรกไม่ถูกต้อง';
    for(const key of ['energy_generated_kwh','bill_before','bill_after','saving_amount']){
      if(report[key]===null||report[key]===''||!Number.isFinite(Number(report[key]))||Number(report[key])<0||Number(report[key])>999999999)
        return `ข้อมูล ${key} ในรายงานไม่ถูกต้อง`;
    }
  }
  if(!Array.isArray(data.annual_reports)||data.annual_reports.length>3)return 'รายงานประจำปีรองรับระยะรับประกัน 3 ปี';
  const reportYears=new Set();
  for(const report of data.annual_reports){
    if(!report||typeof report!=='object'||!Number.isInteger(Number(report.year))||Number(report.year)<1||Number(report.year)>3)
      return 'ปีในรายงานรับประกันไม่ถูกต้อง';
    if(reportYears.has(Number(report.year)))return 'มีรายงานประจำปีซ้ำ';
    reportYears.add(Number(report.year));
    for(const key of ['period_start','period_end']){
      if(!validDate(report[key]))return `วันที่ ${key} ในรายงานประจำปีไม่ถูกต้อง`;
    }
    for(const key of ['energy_generated_kwh','bill_before','bill_after','saving_amount']){
      if(report[key]===null||report[key]===''||!Number.isFinite(Number(report[key]))||Number(report[key])<0||Number(report[key])>999999999)
        return `ข้อมูล ${key} ในรายงานประจำปีไม่ถูกต้อง`;
    }
  }
  if(!Array.isArray(data.cleanings)||data.cleanings.length>3)return 'กำหนดการล้างแผงรองรับ 3 ปี';
  const cleaningYears=new Set();
  for(const cleaning of data.cleanings){
    if(!cleaning||typeof cleaning!=='object'||!Number.isInteger(Number(cleaning.year))||Number(cleaning.year)<1||Number(cleaning.year)>3
      ||!validDate(cleaning.scheduled_date)||typeof cleaning.completed!=='boolean'||(cleaning.completed&&!validDate(cleaning.completed_date)))
      return 'กำหนดการล้างแผงไม่ถูกต้อง';
    if(cleaningYears.has(Number(cleaning.year)))return 'มีกำหนดการล้างแผงซ้ำ';
    cleaningYears.add(Number(cleaning.year));
  }
  return null;
}
app.get('/api/projects/:id/lifecycle',auth,allow('admin'),asyncRoute(async(req,res)=>{
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[row]]=await pool.execute('SELECT data,updated_at FROM project_lifecycle WHERE project_id=?',[req.params.id]);
  const data=row?.data?(typeof row.data==='string'?JSON.parse(row.data):row.data):defaultLifecycleData;
  res.json({lifecycle:{...defaultLifecycleData,...data},updated_at:row?.updated_at||null,stages:lifecycleStages.map(value=>({value,label:lifecycleStageLabels[value]}))});
}));
app.put('/api/projects/:id/lifecycle',auth,allow('admin'),asyncRoute(async(req,res)=>{
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const error=validateLifecycleData(req.body);
  if(error)return res.status(400).json({error});
  const data={...defaultLifecycleData,...req.body};
  await pool.execute(`INSERT INTO project_lifecycle(project_id,data,updated_by) VALUES(?,?,?)
    ON DUPLICATE KEY UPDATE data=VALUES(data),updated_by=VALUES(updated_by)`,
  [req.params.id,JSON.stringify(data),req.user.id]);
  await audit(req.user.id,'UPDATE_PROJECT_LIFECYCLE','project',req.params.id,{stage:data.stage},req);
  res.json({message:'บันทึกข้อมูลวงจรโครงการแล้ว',lifecycle:data});
}));
app.get('/api/projects/:id/lifecycle/documents/:kind.pdf',auth,allow('admin'),asyncRoute(async(req,res)=>{
  const documentTitles={
    quotation:'ใบเสนอราคา (ฉบับร่าง)',deposit:'ใบแจ้งชำระเงินมัดจำ 50% (ฉบับร่าง)',
    handover:'เอกสารส่งมอบงาน (ฉบับร่าง)',balance:'ใบแจ้งชำระเงินส่วนที่เหลือ 50% (ฉบับร่าง)',
    permit:'ข้อมูลประกอบคำขออนุญาตการไฟฟ้า (ฉบับร่าง)',
    'monthly-savings':'รายงานผลประหยัดไฟเดือนแรก (ฉบับร่าง)',
    'annual-savings':'รายงานผลประหยัดไฟประจำปี (ฉบับร่าง)',
    'cleaning-schedule':'กำหนดการล้างแผงโซลาร์เซลล์ (ฉบับร่าง)'
  };
  if(!Object.hasOwn(documentTitles,req.params.kind))return res.status(404).json({error:'ไม่พบเอกสารประเภทนี้'});
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[project]]=await pool.execute(`SELECT p.project_code,p.project_name,p.customer_name,p.site_address,p.system_capacity_kwp,
    s.data FROM projects p LEFT JOIN project_lifecycle s ON s.project_id=p.id WHERE p.id=?`,[req.params.id]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  const data=project.data?(typeof project.data==='string'?JSON.parse(project.data):project.data):defaultLifecycleData;
  const lifecycle={...defaultLifecycleData,...data};
  const kind=req.params.kind;
  if(kind==='quotation'&&lifecycle.quote_total===null)return res.status(409).json({error:'กรุณาบันทึกยอดเสนอราคาก่อนสร้างเอกสาร'});
  if(['deposit','balance'].includes(kind)&&(!Number(lifecycle.quote_total)||Number(lifecycle.quote_total)<=0))
    return res.status(409).json({error:'กรุณาบันทึกยอดเสนอราคาก่อนสร้างเอกสาร'});
  if(kind==='handover'&&!lifecycle.installation_completed_date)return res.status(409).json({error:'กรุณาบันทึกวันที่ติดตั้งเสร็จก่อนสร้างเอกสารส่งมอบ'});
  if(kind==='monthly-savings'&&!lifecycle.monthly_report)return res.status(409).json({error:'กรุณาบันทึกข้อมูลรายงานเดือนแรกก่อนสร้างเอกสาร'});
  if(kind==='annual-savings'&&!lifecycle.annual_reports.length)return res.status(409).json({error:'กรุณาบันทึกรายงานประจำปีก่อนสร้างเอกสาร'});
  const pdf=createPdf({size:'A4',margin:48}),doc=pdf.doc;
  const width=doc.page.width-doc.page.margins.left-doc.page.margins.right;
  const green='#058096',ink='#192a22',muted='#65756c',line='#d7e5e8';
  const writeLine=(text,{bold=false,size=10,color=ink,gap=5}={})=>{
    const value=String(text??'-');
    const font=pdfFontFor(value,bold);
    doc.font(font).fontSize(size).fillColor(color);
    writePdfText(doc,value,{width,lineGap:2});
    doc.moveDown(gap/10);
  };
  const writeSection=title=>{
    doc.moveDown(0.5);
    writeLine(title,{bold:true,size:12,color:green,gap:3});
    doc.moveTo(doc.page.margins.left,doc.y).lineTo(doc.page.margins.left+width,doc.y).strokeColor(line).stroke();
    doc.moveDown(0.3);
  };
  const writePair=(label,value)=>writeLine(`${label}: ${value??'-'}`);
  const money=value=>`${Number(value||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})} บาท`;
  const docType=kind==='annual-savings'?'annual':kind;
  doc.rect(doc.page.margins.left,doc.page.margins.top-10,width,5).fill(green);
  doc.y=doc.page.margins.top+5;
  writeLine(documentTitles[kind],{bold:true,size:18,color:green,gap:6});
  writePair('โครงการ',project.project_name);
  writePair('รหัสโครงการ',project.project_code);
  writePair('ลูกค้า',project.customer_name||'-');
  writePair('สถานที่ติดตั้ง',project.site_address||'-');
  writePair('ผู้ติดต่อ',lifecycle.customer_contact_name||project.customer_name||'-');
  writePair('โทรศัพท์',lifecycle.customer_phone||'-');
  writePair('วันที่จัดทำ',formatPdfDate());
  if(kind==='quotation'){
    writeSection('รายการอุปกรณ์และประมาณราคา');
    const items=lifecycle.equipment;
    if(items.length){
      for(const [index,item] of items.entries()){
        const total=Number(item.quantity)*Number(item.unit_price);
        writeLine(`${index+1}. ${item.name} — ${item.quantity} ${item.unit} × ${money(item.unit_price)} = ${money(total)}`);
      }
    }else writeLine('อุปกรณ์และขอบเขตงานตามที่สำรวจหน้างาน');
    writeSection('สรุปราคา');
    writePair('ขนาดระบบ',project.system_capacity_kwp?`${project.system_capacity_kwp} kWp`:'-');
    writePair('ยอดเสนอราคา',money(lifecycle.quote_total));
    writePair('มัดจำ 50%',money(Number(lifecycle.quote_total)/2));
    writePair('ยอดชำระส่วนที่เหลือ 50%',money(Number(lifecycle.quote_total)/2));
    writePair('ยืนราคาถึงวันที่',lifecycle.quote_valid_until||'-');
    writeLine('เอกสารฉบับร่าง ต้องตรวจสอบรายละเอียดราคา เงื่อนไข ภาษี และข้อมูลผู้ขายก่อนนำไปใช้', {size:9,color:muted});
  }else if(['deposit','balance'].includes(kind)){
    const amount=Number(lifecycle.quote_total)/2;
    writeSection(kind==='deposit'?'รายการเรียกเก็บเงินมัดจำ':'รายการเรียกเก็บเงินส่วนที่เหลือ');
    writePair('ยอดเสนอราคาทั้งโครงการ',money(lifecycle.quote_total));
    writePair('อัตราชำระ', '50%');
    writePair('ยอดเรียกเก็บ',money(amount));
    writePair('สถานะ',kind==='deposit'?(lifecycle.deposit_paid?'ชำระแล้ว':'รอชำระ'):(lifecycle.balance_paid?'ชำระแล้ว':'รอชำระ'));
    writePair('วันที่ชำระ',kind==='deposit'?(lifecycle.deposit_paid_at||'-'):(lifecycle.balance_paid_at||'-'));
    writeLine('เอกสารฉบับร่างนี้เป็นใบแจ้งชำระเงิน ไม่ใช่ใบกำกับภาษี กรุณาตรวจสอบข้อมูลผู้ขายและบัญชีก่อนส่งให้ลูกค้า',{size:9,color:muted});
  }else if(kind==='handover'){
    writeSection('รายละเอียดการส่งมอบ');
    writePair('วันที่ติดตั้งเสร็จ',lifecycle.installation_completed_date);
    writePair('วันที่ส่งมอบ',lifecycle.handover_date||'-');
    writePair('ขนาดระบบ',project.system_capacity_kwp?`${project.system_capacity_kwp} kWp`:'-');
    writePair('เริ่มรับประกัน',lifecycle.warranty_start_date||lifecycle.installation_completed_date);
    writePair('ระยะรับประกัน', '3 ปี (โปรดตรวจสอบตามเงื่อนไขผู้ผลิตและสัญญา)');
    writeLine('ผู้ส่งมอบ: ______________________________       ผู้รับมอบ: ______________________________');
  }else if(kind==='permit'){
    writeSection('ข้อมูลประกอบคำขอ');
    writePair('ชื่อผู้ใช้ไฟ/ลูกค้า',project.customer_name||'-');
    writePair('สถานที่ติดตั้ง',project.site_address||'-');
    writePair('กำลังติดตั้ง',project.system_capacity_kwp?`${project.system_capacity_kwp} kWp`:'-');
    writePair('เลขหมายผู้ใช้ไฟ',lifecycle.utility_account_number||'-');
    writePair('สถานะคำขอ',({not_started:'ยังไม่เริ่ม',submitted:'ยื่นแล้ว',approved:'อนุมัติแล้ว',rejected:'ส่งกลับแก้ไข'})[lifecycle.utility_permit_status]);
    writePair('วันที่ยื่นคำขอ',lifecycle.utility_permit_submitted_at||'-');
    writePair('วันที่อนุมัติ',lifecycle.utility_permit_approved_at||'-');
    writeLine('เอกสารฉบับร่างเพื่อรวบรวมข้อมูล ไม่ใช่แบบฟอร์มราชการ กรุณาตรวจสอบแบบฟอร์มและข้อกำหนดล่าสุดกับการไฟฟ้าที่รับผิดชอบ',{size:9,color:muted});
  }else if(kind==='monthly-savings'||kind==='annual-savings'){
    writeSection(kind==='monthly-savings'?'ผลติดตามหลังติดตั้งเดือนแรก':'ผลติดตามประจำปีในช่วงรับประกัน');
    const reports=kind==='monthly-savings'?[lifecycle.monthly_report]:lifecycle.annual_reports;
    for(const report of reports){
      writePair(kind==='monthly-savings'?'ช่วงรายงาน':'ปีรับประกัน',kind==='monthly-savings'?`${report.period_start} ถึง ${report.period_end}`:`ปีที่ ${report.year} (${report.period_start} ถึง ${report.period_end})`);
      writePair('พลังงานที่ผลิตได้',`${Number(report.energy_generated_kwh).toLocaleString('th-TH')} kWh`);
      writePair('ค่าไฟก่อนติดตั้ง',money(report.bill_before));
      writePair('ค่าไฟหลังติดตั้ง',money(report.bill_after));
      writePair('ยอดประหยัดที่บันทึก',money(report.saving_amount));
      writeSection('ข้อมูลรายงาน');
    }
    writeLine('ผลประหยัดอ้างอิงจากข้อมูลที่ผู้ใช้บันทึก กรุณาตรวจสอบใบแจ้งค่าไฟและข้อมูลระบบก่อนส่งลูกค้า',{size:9,color:muted});
  }else if(kind==='cleaning-schedule'){
    writeSection('กำหนดการดูแลตามรอบรับประกัน 3 ปี');
    for(const cleaning of lifecycle.cleanings){
      writePair(`ล้างแผงปีที่ ${cleaning.year}`,`${cleaning.scheduled_date}${cleaning.completed?' (ดำเนินการแล้ว)':' (รอดำเนินการ)'}`);
      if(cleaning.completed)writePair('วันที่ดำเนินการ',cleaning.completed_date||'-');
    }
    if(!lifecycle.cleanings.length)writeLine('ยังไม่มีกำหนดการ กรุณาบันทึกวันที่ติดตั้งเสร็จและสร้างกำหนดการล้างแผง');
    writeLine('กำหนดการนี้เป็นรายการเตือนภายใน โปรดยืนยันวันนัดกับลูกค้าก่อนเข้าพื้นที่',{size:9,color:muted});
  }
  if(!['handover','cleaning-schedule'].includes(docType)){
    doc.moveDown(1.5);
    writeLine('ผู้จัดทำ: ______________________________       ผู้ตรวจสอบ: ______________________________',{size:9,color:muted});
  }
  const safeCode=String(project.project_code).replace(/[^a-zA-Z0-9_-]/g,'_');
  await sendPdf(res,`${kind}-${safeCode}.pdf`,pdf);
}));
app.get('/api/service-calendar',auth,allow('admin'),asyncRoute(async(req,res)=>{
  const [rows]=await pool.query(`SELECT p.id project_id,p.project_code,p.project_name,p.customer_name,p.site_address,
    s.data FROM projects p JOIN project_lifecycle s ON s.project_id=p.id
    WHERE s.data IS NOT NULL AND JSON_VALID(s.data) ORDER BY p.project_name`);
  const addMonths=(iso,months)=>{
    const date=new Date(`${iso}T00:00:00Z`);
    const day=date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth()+months);
    const lastDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(day,lastDay));
    return date.toISOString().slice(0,10);
  };
  const events=[];
  for(const row of rows){
    const stored=typeof row.data==='string'?JSON.parse(row.data):row.data;
    const data={...defaultLifecycleData,...stored};
    const project={project_id:row.project_id,project_code:row.project_code,project_name:row.project_name,customer_name:row.customer_name,site_address:row.site_address};
    if(data.installation_scheduled_date){
      events.push({...project,type:'installation',date:data.installation_scheduled_date,title:'นัดติดตั้งระบบโซลาร์เซลล์',completed:Boolean(data.installation_completed_date)});
    }
    if(data.installation_completed_date){
      events.push({...project,type:'monthly_report',date:addMonths(data.installation_completed_date,1),title:'จัดทำรายงานประหยัดไฟเดือนแรก',completed:Boolean(data.monthly_report)});
      for(let year=1;year<=3;year++){
        const date=addMonths(data.installation_completed_date,year*12);
        const report=(data.annual_reports||[]).find(item=>Number(item.year)===year);
        events.push({...project,type:'annual_report',year,date,title:`จัดทำรายงานประหยัดไฟปีที่ ${year}`,completed:Boolean(report)});
        const cleaning=(data.cleanings||[]).find(item=>Number(item.year)===year);
        events.push({...project,type:'cleaning',year,date:cleaning?.scheduled_date||date,title:`ล้างแผงโซลาร์เซลล์ปีที่ ${year}`,completed:Boolean(cleaning?.completed),completed_date:cleaning?.completed_date||''});
      }
    }else{
      for(const cleaning of data.cleanings||[]){
        if(!cleaning.scheduled_date)continue;
        events.push({...project,type:'cleaning',year:Number(cleaning.year),date:cleaning.scheduled_date,title:`ล้างแผงโซลาร์เซลล์ปีที่ ${cleaning.year}`,completed:Boolean(cleaning.completed),completed_date:cleaning.completed_date||''});
      }
    }
  }
  const [appointments]=await pool.query(`SELECT p.id project_id,p.project_code,p.project_name,p.customer_name,p.site_address,
    t.data FROM projects p JOIN project_tracking t ON t.project_id=p.id
    WHERE t.data IS NOT NULL AND JSON_VALID(t.data) ORDER BY p.project_name`);
  for(const row of appointments){
    const tracking=typeof row.data==='string'?JSON.parse(row.data):row.data;
    const project={project_id:row.project_id,project_code:row.project_code,project_name:row.project_name,customer_name:row.customer_name,site_address:row.site_address};
    for(const appointment of [
      {type:'installation',key:'installation',date:tracking.installation_date,time:tracking.installation_time,title:'นัดติดตั้ง'},
      {type:'commissioning',key:'commissioning',date:tracking.commissioning_date,time:tracking.commissioning_time,title:'Commissioning'}
    ]){
      if(!appointment.date)continue;
      const existing=events.find(event=>String(event.project_id)===String(project.project_id)&&event.type===appointment.type&&event.date===appointment.date);
      if(existing){existing.time=appointment.time||existing.time||'';continue}
      events.push({...project,type:appointment.type,date:appointment.date,time:appointment.time||'',title:appointment.title,completed:Boolean(tracking.checks?.[appointment.key])});
    }
  }
  const [manualEvents]=await pool.query(`SELECT e.id,e.project_id,e.title,DATE_FORMAT(e.event_date,'%Y-%m-%d') date,
    TIME_FORMAT(e.event_time,'%H:%i') time,e.note,p.project_code,p.project_name,p.customer_name,p.site_address
    FROM calendar_events e LEFT JOIN projects p ON p.id=e.project_id ORDER BY e.event_date,e.event_time,e.id`);
  events.push(...manualEvents.map(event=>({...event,source:'manual',type:'manual',completed:false})));
  res.json({events});
}));
app.post('/api/calendar-events',auth,allow('admin'),asyncRoute(async(req,res)=>{
  const {title,date,time='',project_id='',note=''}=req.body||{};
  if(typeof title!=='string'||!title.trim()||title.length>200)return res.status(400).json({error:'กรุณาระบุหัวข้อนัดหมายไม่เกิน 200 ตัวอักษร'});
  const validDate=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())&&new Date(`${date}T00:00:00Z`).toISOString().slice(0,10)===date;
  if(!validDate)return res.status(400).json({error:'กรุณาระบุวันที่ที่ถูกต้อง'});
  if(time!==''&&(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))return res.status(400).json({error:'กรุณาระบุเวลาที่ถูกต้อง'});
  if(typeof note!=='string'||note.length>2000)return res.status(400).json({error:'หมายเหตุต้องมีความยาวไม่เกิน 2,000 ตัวอักษร'});
  let projectId=null,project=null;
  if(project_id!==''){
    if(!/^\d+$/.test(String(project_id)))return res.status(400).json({error:'โครงการที่เลือกไม่ถูกต้อง'});
    const [projects]=await pool.execute('SELECT id,project_code,project_name,customer_name,site_address FROM projects WHERE id=?',[project_id]);
    if(!projects.length)return res.status(400).json({error:'ไม่พบโครงการที่เลือก'});
    project=projects[0];projectId=project.id;
  }
  const [result]=await pool.execute('INSERT INTO calendar_events(project_id,title,event_date,event_time,note,created_by) VALUES(?,?,?,?,?,?)',
    [projectId,title.trim(),date,time||null,note.trim(),req.user.id]);
  const [[saved]]=await pool.execute("SELECT id,project_id,title,DATE_FORMAT(event_date,'%Y-%m-%d') date,TIME_FORMAT(event_time,'%H:%i') time,note FROM calendar_events WHERE id=?",[result.insertId]);
  const event={...saved,...project,source:'manual',type:'manual',completed:false};
  await audit(req.user.id,'CREATE_CALENDAR_EVENT','calendar_event',result.insertId,{title:event.title,date:event.date,project_id:projectId},req);
  res.status(201).json({message:'เพิ่มนัดหมายในปฏิทินแล้ว',event});
}));
app.delete('/api/calendar-events/:id',auth,allow('admin'),asyncRoute(async(req,res)=>{
  const [result]=await pool.execute('DELETE FROM calendar_events WHERE id=?',[req.params.id]);
  if(!result.affectedRows)return res.status(404).json({error:'ไม่พบนัดหมาย'});
  await audit(req.user.id,'DELETE_CALENDAR_EVENT','calendar_event',req.params.id,{},req);
  res.json({message:'ลบนัดหมายแล้ว'});
}));

function normalizeEquipmentCutSheetItems(items){
  if(!Array.isArray(items)||items.length>200)return {error:'ข้อมูลใบตัดสต็อกไม่ถูกต้อง'};
  const normalized=[],seen=new Set();
  for(const item of items){
    const id=String(item?.id||''),size=String(item?.size||'').trim(),quantity=String(item?.quantity??'').trim();
    const custom=item?.custom===true,label=String(item?.label||'').trim(),side=String(item?.side||'');
    const isAllowedId=custom?/^custom_[0-9a-f-]{36}$/i.test(id)&&['left','right'].includes(side)&&label.length>0&&label.length<=200:equipmentCutSheetItemIds.has(id);
    if(!isAllowedId||seen.has(id)||size.length>120||quantity.length>32)
      return {error:'รายการหรือขนาดในใบตัดสต็อกไม่ถูกต้อง'};
    if(quantity&&(!/^\d+(?:\.\d+)?$/.test(quantity)||!Number.isFinite(Number(quantity))||Number(quantity)>1000000))
      return {error:'จำนวนต้องเป็นตัวเลขตั้งแต่ 0 ถึง 1,000,000'};
    seen.add(id);
    normalized.push(custom?{id,custom:true,side,label,size,quantity}:{id,size,quantity});
  }
  return {items:normalized};
}

app.get('/api/projects/:id/equipment-cut-sheet', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  if (!(await canAccessProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[project]]=await pool.execute('SELECT id FROM projects WHERE id=?',[req.params.id]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[sheet]]=await pool.execute('SELECT items FROM project_equipment_cut_sheets WHERE project_id=?',[req.params.id]);
  const items=sheet?(typeof sheet.items==='string'?JSON.parse(sheet.items):sheet.items):[];
  res.json({items:Array.isArray(items)?items:[]});
}));
app.put('/api/projects/:id/equipment-cut-sheet', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  if (!(await canWorkOnProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const result=normalizeEquipmentCutSheetItems(req.body?.items);
  if(result.error)return res.status(400).json({error:result.error});
  const [[project]]=await pool.execute('SELECT workflow_status FROM projects WHERE id=?',[req.params.id]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  if(project.workflow_status==='approved'||(req.user.role==='field_worker'&&!['unassigned','assigned','in_progress','changes_requested'].includes(project.workflow_status)))
    return res.status(409).json({error:'โครงการนี้ปิดการแก้ไขใบตัดสต็อกแล้ว'});
  await pool.execute(`INSERT INTO project_equipment_cut_sheets(project_id,items,updated_by) VALUES(?,?,?)
    ON DUPLICATE KEY UPDATE items=VALUES(items),updated_by=VALUES(updated_by)`,[req.params.id,JSON.stringify(result.items),req.user.id]);
  await audit(req.user.id,'UPDATE_EQUIPMENT_CUT_SHEET','project',req.params.id,{itemCount:result.items.length},req);
  res.json({message:'บันทึกใบตัดสต็อกอุปกรณ์แล้ว'});
}));
app.get('/api/projects/:id/equipment-cut-sheet/:assignee', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  const {assignee}=req.params;
  if(!['contractor','installer'].includes(assignee))return res.status(400).json({error:'ประเภทผู้รับผิดชอบใบตัดสต็อกไม่ถูกต้อง'});
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[sheet]]=await pool.execute('SELECT items FROM project_assigned_equipment_cut_sheets WHERE project_id=? AND assignee=?',[req.params.id,assignee]);
  const items=sheet?(typeof sheet.items==='string'?JSON.parse(sheet.items):sheet.items):[];
  res.json({items:Array.isArray(items)?items:[]});
}));
app.put('/api/projects/:id/equipment-cut-sheet/:assignee', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  const {assignee}=req.params;
  if(!['contractor','installer'].includes(assignee))return res.status(400).json({error:'ประเภทผู้รับผิดชอบใบตัดสต็อกไม่ถูกต้อง'});
  if(!(await canWorkOnProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const result=normalizeEquipmentCutSheetItems(req.body?.items);
  if(result.error)return res.status(400).json({error:result.error});
  const [[project]]=await pool.execute('SELECT workflow_status FROM projects WHERE id=?',[req.params.id]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  if(project.workflow_status==='approved'||(req.user.role==='field_worker'&&!['unassigned','assigned','in_progress','changes_requested'].includes(project.workflow_status)))
    return res.status(409).json({error:'โครงการนี้ปิดการแก้ไขใบตัดสต็อกแล้ว'});
  await pool.execute(`INSERT INTO project_assigned_equipment_cut_sheets(project_id,assignee,items,updated_by) VALUES(?,?,?,?)
    ON DUPLICATE KEY UPDATE items=VALUES(items),updated_by=VALUES(updated_by)`,[req.params.id,assignee,JSON.stringify(result.items),req.user.id]);
  await audit(req.user.id,'UPDATE_ASSIGNED_EQUIPMENT_CUT_SHEET','project',req.params.id,{assignee,itemCount:result.items.length},req);
  res.json({message:`บันทึกตัดสต็อก${assignee==='contractor'?'ผู้รับเหมา':'ผู้ติดตั้ง'}แล้ว`});
}));

app.get('/api/projects/:id/boq', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  if (!(await canAccessProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[saved]]=await pool.execute('SELECT items,updated_at FROM project_boqs WHERE project_id=?',[req.params.id]);
  const items=saved?(typeof saved.items==='string'?JSON.parse(saved.items):saved.items):projectBoqTemplate.map(item=>({...item}));
  res.json({items:Array.isArray(items)?items.map(item=>({...item,assigned_to:projectBoqAssignee(item)})):[],updated_at:saved?.updated_at||null});
}));
app.put('/api/projects/:id/boq', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  if (!(await canWorkOnProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const items=req.body?.items;
  if(!Array.isArray(items)||items.length>250)return res.status(400).json({error:'ข้อมูล BOQ ไม่ถูกต้อง'});
  const templateIds=new Set(projectBoqTemplate.map(item=>item.id)),normalized=[],seen=new Set();
  for(const entry of items){
    const id=String(entry?.id||''),category=String(entry?.category||'').trim(),item=String(entry?.item||'').trim();
    if(entry?.assigned_to!==undefined&&!['installer','contractor'].includes(entry.assigned_to))
      return res.status(400).json({error:'ส่วนผู้รับผิดชอบ BOQ ไม่ถูกต้อง'});
    const assignedTo=projectBoqAssignee({...entry,category});
    const quantity=String(entry?.quantity??'').trim(),unit=String(entry?.unit||'').trim(),note=String(entry?.note||'').trim();
    const validId=templateIds.has(id)||/^custom_[0-9a-f-]{36}$/i.test(id);
    if(!validId||seen.has(id)||!['installer','contractor'].includes(assignedTo)||!category||category.length>100||!item||item.length>250||quantity.length>32||unit.length>40||note.length>1000)
      return res.status(400).json({error:'กรุณาตรวจสอบหมวดหมู่ รายการ จำนวน หน่วย และหมายเหตุใน BOQ'});
    if(quantity&&(!/^\d+(?:\.\d+)?$/.test(quantity)||!Number.isFinite(Number(quantity))||Number(quantity)>1000000))
      return res.status(400).json({error:'จำนวน BOQ ต้องเป็นตัวเลขตั้งแต่ 0 ถึง 1,000,000'});
    seen.add(id);
    normalized.push({id,assigned_to:assignedTo,category,item,quantity,unit,note});
  }
  const [[project]]=await pool.execute('SELECT workflow_status FROM projects WHERE id=?',[req.params.id]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  if(project.workflow_status==='approved'||(req.user.role==='field_worker'&&!EDITABLE_WORKFLOW.includes(project.workflow_status)))
    return res.status(409).json({error:'โครงการนี้ปิดการแก้ไข BOQ แล้ว'});
  await pool.execute(`INSERT INTO project_boqs(project_id,items,updated_by) VALUES(?,?,?)
    ON DUPLICATE KEY UPDATE items=VALUES(items),updated_by=VALUES(updated_by)`,[req.params.id,JSON.stringify(normalized),req.user.id]);
  await audit(req.user.id,'UPDATE_PROJECT_BOQ','project',req.params.id,{itemCount:normalized.length},req);
  res.json({message:'บันทึก BOQ แล้ว'});
}));

app.get('/api/projects/:id/exports/:kind.pdf', auth, allow('admin','field_worker'), asyncRoute(async (req,res) => {
  const {kind}=req.params;
  const kinds={
    boq:'BOQ วัสดุและอุปกรณ์',
    'site-survey':'ตรวจพื้นที่หน้างาน',
    installation:'ลงพื้นที่ ติดตั้งอุปกรณ์',
    'cut-sheet':'ใบตัดสต็อกอุปกรณ์',
    'cut-sheet-contractor':'ตัดสต็อกผู้รับเหมา',
    'cut-sheet-installer':'ตัดสต็อกผู้ติดตั้ง'
  };
  if(!Object.hasOwn(kinds,kind))return res.status(404).json({error:'ไม่พบเอกสาร PDF ประเภทนี้'});
  if(!(await canAccessProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const projectId=req.params.id;
  const [projectRows]=await pool.execute(`SELECT p.project_code,p.project_name,p.customer_name,p.site_address,
    (SELECT GROUP_CONCAT(DISTINCT ru.full_name ORDER BY ru.full_name SEPARATOR ', ') FROM project_responsibles pr JOIN users ru ON ru.id=pr.user_id WHERE pr.project_id=p.id) responsible_names
    FROM projects p WHERE p.id=?`,[projectId]);
  if(!projectRows.length)return res.status(404).json({error:'ไม่พบโครงการ'});
  let reportData;
  if(kind==='boq'){
    const [[saved]]=await pool.execute('SELECT items FROM project_boqs WHERE project_id=?',[projectId]);
    let items=saved?.items||projectBoqTemplate.map(item=>({...item}));
    if(typeof items==='string')items=JSON.parse(items||'[]');
    reportData={items:Array.isArray(items)?items:[]};
  }else if(kind==='site-survey'){
    const [[survey]]=await pool.execute('SELECT survey_sections,surveyed_at FROM project_site_surveys WHERE project_id=?',[projectId]);
    let sections=survey?.survey_sections||[];
    if(typeof sections==='string')sections=JSON.parse(sections||'[]');
    const [photos]=await pool.execute('SELECT section_key,item_id,file_name,original_name,mime_type FROM project_site_survey_photos WHERE project_id=? ORDER BY uploaded_at,id',[projectId]);
    reportData={sections:Array.isArray(sections)?sections:[],surveyedAt:survey?.surveyed_at,photos};
  }else if(kind==='installation'){
    const [items]=await pool.execute(`SELECT c.category_name,i.item_code,i.item_name,pi.result,pi.note
      FROM project_inspections pi JOIN inspection_items i ON i.id=pi.item_id
      JOIN inspection_categories c ON c.id=i.category_id
      WHERE pi.project_id=? ORDER BY c.sort_order,i.sort_order,i.id`,[projectId]);
    reportData={items};
  }else if(kind==='cut-sheet-contractor'||kind==='cut-sheet-installer'){
    const assignee=kind==='cut-sheet-contractor'?'contractor':'installer';
    const [[sheet]]=await pool.execute('SELECT items FROM project_assigned_equipment_cut_sheets WHERE project_id=? AND assignee=?',[projectId,assignee]);
    let items=sheet?.items||[];
    if(typeof items==='string')items=JSON.parse(items||'[]');
    reportData={items:Array.isArray(items)?items:[]};
  }else{
    const [[sheet]]=await pool.execute('SELECT items FROM project_equipment_cut_sheets WHERE project_id=?',[projectId]);
    let items=sheet?.items||[];
    if(typeof items==='string')items=JSON.parse(items||'[]');
    reportData={items:Array.isArray(items)?items:[]};
  }
  const project=projectRows[0],filename=`${kind}-${project.project_code}.pdf`;
  const isCutSheet=['cut-sheet','cut-sheet-contractor','cut-sheet-installer'].includes(kind);
  const pdf=createPdf({size:'A4',layout:'portrait',margin:kind==='boq'?26:isCutSheet?34:38}),doc=pdf.doc;
  const colors={green:'#058096',pale:'#e5f3f5',ink:'#192a22',muted:'#65756c',line:'#d7e5e8'};
  const regularFont=run=>pdfFontFor(run),boldFont=run=>pdfFontFor(run,true);
  const maxY=()=>doc.page.height-doc.page.margins.bottom;
  const ensureRoom=height=>{if(doc.y+height>maxY())doc.addPage()};
  const measure=(text,width,fontSize,bold=false)=>{
    const value=String(text??'-'),font=pdfFontFor(value,bold);
    doc.font(font).fontSize(fontSize);
    return doc.heightOfString(value,{width,fontSize});
  };
  const drawText=(text,x,y,width,fontSize=9,bold=false,color=colors.ink)=>{
    const value=String(text??'-'),runs=splitThaiRuns(value);
    doc.x=x;doc.y=y;
    runs.forEach((run,index)=>{
      doc.font(bold?boldFont(run):regularFont(run)).fontSize(fontSize).fillColor(color);
      doc.text(run,{width,continued:index<runs.length-1,lineGap:1});
    });
    return doc.y;
  };
  const drawTable=(headers,rows,widths,{repeatHeader=false}={})=>{
    const tableX=doc.page.margins.left,tableWidth=widths.reduce((sum,width)=>sum+width,0);
    const drawRow=(cells,header=false)=>{
      const fontSize=header?8.5:8.5,padding=header?7:6;
      const height=Math.max(26,...cells.map((cell,index)=>measure(cell,widths[index]-padding*2,fontSize,header)+padding*2));
      if(doc.y+height>maxY()){
        doc.addPage();
        if(repeatHeader&&!header)drawRow(headers,true);
      }
      const y=doc.y;
      let x=tableX;
      cells.forEach((cell,index)=>{
        doc.save().rect(x,y,widths[index],height).fillAndStroke(header?colors.green:'#ffffff',header?colors.green:colors.line).restore();
        drawText(cell,x+padding,y+padding,widths[index]-padding*2,fontSize,header,header?'#ffffff':colors.ink);
        x+=widths[index];
      });
      doc.y=y+height;
    };
    drawRow(headers,true);
    rows.forEach(row=>{
      const title=row[0]?.sectionTitle;
      if(!title){drawRow(row,false);return}
      const height=28;
      if(doc.y+height>maxY()){
        doc.addPage();
        if(repeatHeader)drawRow(headers,true);
      }
      const y=doc.y;
      doc.save().rect(tableX,y,tableWidth,height).fillAndStroke(colors.pale,colors.line).restore();
      drawText(title,tableX+7,y+7,tableWidth-14,9.5,true,colors.green);
      doc.y=y+height;
    });
    if(!rows.length)drawRow(['ไม่มีข้อมูล',...headers.slice(1).map(()=> '')],false);
    doc.moveDown(0.9);
  };
  const pageWidth=doc.page.width-doc.page.margins.left-doc.page.margins.right;
  doc.rect(doc.page.margins.left,doc.page.margins.top-8,pageWidth,5).fill(colors.green);
  doc.y=doc.page.margins.top+8;
  if(kind==='boq'){
    doc.y=drawText(kinds[kind],doc.page.margins.left,doc.y,pageWidth,16,true,colors.ink);
    doc.moveDown(0.45);
  }else drawText(kinds[kind],doc.page.margins.left,doc.y,pageWidth,19,true);
  const projectMetadataRows=[
    ['โครงการ',project.project_name||'-'],
    ['รหัสโครงการ',project.project_code||'-'],
    ['ลูกค้า',project.customer_name||'-'],
    ['สถานที่ติดตั้ง',project.site_address||'-'],
    ['ผู้รับผิดชอบ',project.responsible_names||'-'],
    ['วันที่จัดทำ',formatPdfDate()]
  ];
  if(kind==='site-survey'&&reportData.surveyedAt)projectMetadataRows.push(['วันที่สำรวจ',formatPdfDate(reportData.surveyedAt)]);
  if(kind==='boq'){
    doc.moveDown(0.3);
    doc.y=drawText(`โครงการ: ${project.project_name||'-'}  |  รหัสโครงการ: ${project.project_code}`,doc.page.margins.left,doc.y,pageWidth,8.5,true,colors.ink)+3;
    doc.y=drawText(`ลูกค้า: ${project.customer_name||'-'}  |  วันที่จัดทำ: ${formatPdfDate()}`,doc.page.margins.left,doc.y,pageWidth,8,false,colors.muted)+5;
  }else if(isCutSheet){
    doc.moveDown(0.45);
    const metadataLines=[
      `โครงการ: ${project.project_name||'-'}  |  รหัส: ${project.project_code||'-'}`,
      `ลูกค้า: ${project.customer_name||'-'}  |  วันที่จัดทำ: ${formatPdfDate()}`
    ];
    metadataLines.forEach(line=>{
      doc.y=drawText(line,doc.page.margins.left,doc.y,pageWidth,8,false,colors.muted)+1;
    });
    doc.y+=2;
  }else{
    doc.moveDown(1.8);
    drawTable(['ข้อมูลโครงการ','รายละเอียด'],projectMetadataRows,[116,pageWidth-116]);
  }
  if(kind==='site-survey'){
    const rows=[];
    reportData.sections.forEach(section=>{
      rows.push([{sectionTitle:section.title||'หัวข้อสำรวจ'},'','']);
      (Array.isArray(section.items)?section.items:[]).forEach(item=>{
        const label=String(item.label||'หัวข้อย่อย').trim();
        const isNote=item.side==='right'||label.toLowerCase()==='note';
        const value=String(item.value||'').trim();
        rows.push([isNote?'หมายเหตุ':label,value,item.checked?'เลือกแล้ว':'']);
      });
    });
    drawTable(['หัวข้อสำรวจ / รายการ','รายละเอียด','สถานะ'],rows,[190,252,pageWidth-442]);
    const itemLabels=new Map(reportData.sections.flatMap(section=>(Array.isArray(section.items)?section.items:[]).map(item=>[item.id,item.label||'หัวข้อย่อย'])));
    const photoSectionLabels={pv_layout:'PV Layout',inverter_panel:'Inverter Panel',route_line:'Route line',subitem:'รูปภาพหัวข้อย่อย'};
    reportData.photos.forEach(photo=>{
      const filename=path.basename(photo.file_name||''),imagePath=path.join(uploadDir,filename);
      const title=photo.section_key==='subitem'?itemLabels.get(photo.item_id)||'หัวข้อย่อย':photoSectionLabels[photo.section_key]||'ภาพสำรวจ';
      if(!['image/jpeg','image/png'].includes(photo.mime_type)||!fs.existsSync(imagePath))return;
      try{
        const image=doc.openImage(imagePath),imageScale=Math.min(pageWidth/image.width,480/image.height);
        const imageWidth=image.width*imageScale,imageHeight=image.height*imageScale;
        const titleText=`ภาพประกอบ: ${title}`;
        const titleHeight=measure(titleText,pageWidth,9,true);
        ensureRoom(titleHeight+imageHeight+20);
        let y=drawText(titleText,doc.page.margins.left,doc.y,pageWidth,9,true)+8;
        doc.image(imagePath,{x:doc.page.margins.left,y,width:imageWidth,height:imageHeight});
        doc.y=y+imageHeight+14;
      }catch(error){console.warn('Skipping survey image in PDF:',error.message)}
    });
  }else if(kind==='installation'){
    const resultLabels={pass:'ผ่าน',fail:'ไม่ผ่าน',pending:'ยังไม่ตรวจ',na:'ไม่เกี่ยวข้อง'};
    const rows=[];let category='';
    reportData.items.forEach(item=>{
      if(item.category_name!==category){category=item.category_name;rows.push([{sectionTitle:category},'','',''])}
      rows.push([item.item_code||'-',item.item_name||'-',resultLabels[item.result]||'ยังไม่ตรวจ',item.note||'']);
    });
    drawTable(['รหัสรายการ','รายการตรวจสอบ','ผลตรวจ','หมายเหตุ'],rows,[76,205,90,pageWidth-371]);
  }else if(kind==='boq'){
    const boqSections=[
      {id:'installer',title:'ส่วนที่ 1 ผู้ติดตั้ง'},
      {id:'contractor',title:'ส่วนที่ 2 ผู้รับเหมา'}
    ];
    const tableX=doc.page.margins.left,lineColor='#303030',headerFill='#f3d0b8';
    const widths=[56,105,30,166,48,52,pageWidth-457];
    const headers=['วันที่','หมวดหมู่','ลำดับ','รายการวัสดุ/อุปกรณ์','จำนวน','หน่วย','หมายเหตุ'];
    const headerHeight=20,rowFontSize=7.2,padding=3;
    const drawBoqCell=(text,x,y,width,height,{fill='#ffffff',bold=false,align='left'}={})=>{
      const cursorX=doc.x,cursorY=doc.y;
      doc.save().lineWidth(0.45).rect(x,y,width,height).fillAndStroke(fill,lineColor).restore();
      const value=String(text??'');
      if(value){
        const textWidth=width-padding*2;
        const textHeight=measure(value,textWidth,rowFontSize,bold);
        const runs=splitThaiRuns(value);
        doc.x=x+padding;
        doc.y=y+Math.max(2,(height-textHeight)/2);
        runs.forEach((run,index)=>{
          doc.font(pdfFontFor(run,bold)).fontSize(rowFontSize).fillColor(colors.ink);
          doc.text(run,{width:textWidth,height:Math.max(rowFontSize+2,height-4),align,valign:'center',continued:index<runs.length-1,lineGap:0});
        });
      }
      doc.x=cursorX;
      doc.y=cursorY;
    };
    const drawBoqHeader=()=>{
      const headerY=doc.y;
      let x=tableX;
      headers.forEach((header,index)=>{
        drawBoqCell(header,x,headerY,widths[index],headerHeight,{fill:headerFill,bold:true,align:'center'});
        x+=widths[index];
      });
      doc.y=headerY+headerHeight;
    };
    const rowHeight=item=>{
      const values=[String(item.item||'-'),String(item.quantity??''),String(item.unit||''),String(item.note||'')];
      const columnWidths=widths.slice(3);
      return Math.max(17,...values.map((value,index)=>measure(value,columnWidths[index]-padding*2,rowFontSize)+padding*2+2));
    };
    drawBoqHeader();
    const pageStart=()=>{doc.addPage();doc.y=doc.page.margins.top;drawBoqHeader()};
    boqSections.forEach(section=>{
      if(doc.y+26>maxY())pageStart();
      drawBoqCell(section.title,tableX,doc.y,pageWidth,24,{fill:colors.pale,bold:true});
      doc.y+=24;
      const categories=new Map();
      reportData.items.filter(item=>projectBoqAssignee(item)===section.id).forEach(item=>{
        const category=String(item.category||'อื่นๆ').trim()||'อื่นๆ';
        if(!categories.has(category))categories.set(category,[]);
        categories.get(category).push(item);
      });
      if(!categories.size){
        if(doc.y+24>maxY())pageStart();
        drawBoqCell('ไม่มีรายการ',tableX,doc.y,pageWidth,24,{align:'center'});
        doc.y+=24;
      }
      categories.forEach((items,category)=>{
      const numbered=items.map((item,index)=>({item,number:index+1,height:rowHeight(item)}));
      if(!numbered.length)return;
      const groupHeight=numbered.reduce((sum,row)=>sum+row.height,0);
      if(groupHeight<=maxY()-doc.page.margins.top-headerHeight&&groupHeight>maxY()-doc.y)pageStart();
      let offset=0;
      while(offset<numbered.length){
        let available=maxY()-doc.y;
        if(available<17){pageStart();available=maxY()-doc.y}
        let end=offset,totalHeight=0;
        while(end<numbered.length&&totalHeight+numbered[end].height<=available){
          totalHeight+=numbered[end].height;
          end++;
        }
        if(end===offset){pageStart();available=maxY()-doc.y;end=offset;totalHeight=0;
          while(end<numbered.length&&totalHeight+numbered[end].height<=available){
            totalHeight+=numbered[end].height;
            end++;
          }
        }
        if(end===offset)throw new Error('BOQ PDF row is too tall to fit on a page');
        let y=doc.y;
        drawBoqCell(formatPdfDate(),tableX,y,widths[0],totalHeight,{align:'center'});
        drawBoqCell(category,tableX+widths[0],y,widths[1],totalHeight,{align:'center'});
        for(let index=offset;index<end;index++){
          const entry=numbered[index],item=entry.item,height=entry.height;
          const values=[String(entry.number),String(item.item||'-'),String(item.quantity??''),String(item.unit||''),String(item.note||'')];
          let x=tableX+widths[0]+widths[1];
          values.forEach((value,column)=>{
            const columnIndex=column+2;
            drawBoqCell(value,x,y,widths[columnIndex],height,{align:column===0||column===2?'center':'left'});
            x+=widths[columnIndex];
          });
          y+=height;
        }
        doc.y+=totalHeight;
        offset=end;
        if(offset<numbered.length)pageStart();
      }
      });
    });
  }else{
    const labels=new Map([
      ['box','BOX'],['pull_box','Pull Box (กล่องเหล็ก)'],['kbjq_panel','ตู้ไฟ KBJQ'],['kbss_switchboard','ตู้สวิทซ์บอร์ด KBSS'],
      ['circuit_breaker_kA','เซอร์กิต (ระบุ P / A / kA)'],['circuit_breaker_kA_2','เซอร์กิต (ระบุ P / A / kA)'],
      ['breaker_A_1','เบรกเกอร์ (ระบุ P / A)'],['breaker_A_2','เบรกเกอร์ (ระบุ P / A)'],
      ['cv_cable_1','สาย CV (ระบุ Sqmm.)'],['cv_cable_2','สาย CV (ระบุ Sqmm.)'],['red_dc_cable','สาย DC สีแดง (m.)'],
      ['ac_cable','สาย AC'],['lan_cable','สายแลน'],['mc4','MC4'],['wireway','รางไวเวย์'],['shallow_channel','รางซีตื้น'],
      ['plastic_trunking','รางพลาสติก'],['white_conduit','ท่อขาว'],['white_corrugated_conduit','ท่อลูกฟูกขาว'],
      ['crab_clamp','แคล้มก้ามปู'],['connector','คอนเนคเตอร์'],['straight_coupler','ข้อต่อตรง'],['threaded_coupler','ข้อต่อเกลียว'],
      ['flex_conduit','ท่อเฟล็ก'],['flex_conduit_connector','คอนเนคเตอร์ท่อเฟล็ก'],['conduit_clamp','แคล้มประกับ'],
      ['emt_conduit','ท่อ EMT'],['imc_conduit','ท่อ IMC'],['rail_4_8m','Rail 4.8 m.'],['mid_clamp','Mid Clamp (มิดแคล้มป์)'],
      ['end_clamp','End Clamp (เอ็นแคล้มป์)'],['rail_splice','Rail Splice (ต่อราง)'],['grounding_lug','Grounding Lug (ล็อคกราวน์)'],
      ['grounding_clip','Grounding Clip (แผ่นกราวน์)'],['pantile','Pantile (แพนไทน์)'],['hanger_bolt','Hanger Bolt (แฮงเกอร์โบลท์)'],
      ['l_feet','L-Feet (แอล)'],['seam_clamp','Seam Clamp (แคล้มป์หนีบลอน)'],['cable_clip','Cable Clip (คลิปล็อกสายไฟ)']
    ]);
    const leftIds=new Set(['box','pull_box','kbjq_panel','kbss_switchboard','circuit_breaker_kA','circuit_breaker_kA_2','breaker_A_1','breaker_A_2','cv_cable_1','cv_cable_2','red_dc_cable','ac_cable','lan_cable','mc4','wireway','shallow_channel','plastic_trunking','white_conduit','white_corrugated_conduit','crab_clamp','connector','straight_coupler','threaded_coupler','flex_conduit','flex_conduit_connector','conduit_clamp','emt_conduit','imc_conduit']);
    const hasValue=item=>item.custom
      ?Boolean(String(item.label||'').trim())
      :Boolean(String(item.size||'').trim()||String(item.quantity??'').trim());
    const leftItems=reportData.items.filter(item=>hasValue(item)&&(item.custom?item.side==='left':leftIds.has(item.id)));
    const rightItems=reportData.items.filter(item=>hasValue(item)&&(item.custom?item.side==='right':!leftIds.has(item.id)));
    if(!leftItems.length&&!rightItems.length){
      drawTable(['ใบตัดสต็อกอุปกรณ์'],[['ยังไม่มีรายการที่กรอกข้อมูล']],[pageWidth]);
      return sendPdf(res,filename,pdf);
    }
    const halfWidth=(pageWidth-14)/2,leftWidths=[halfWidth*0.53,halfWidth*0.27,halfWidth*0.20],rightWidths=[halfWidth*0.76,halfWidth*0.24],gap=14;
    const drawCutHeaders=()=>{
      const headingHeight=18,headerHeight=16;
      ensureRoom(headingHeight+headerHeight);
      const top=doc.y,leftX=doc.page.margins.left,rightX=leftX+halfWidth+gap;
      [[leftX,'รายการ'],[rightX,'รายการอุปกรณ์เสริม']].forEach(([x,title])=>{
        doc.save().rect(x,top,halfWidth,headingHeight).fill(colors.pale).restore();
        drawText(title,x+7,top+3,halfWidth-14,9,true,colors.green);
      });
      const headerY=top+headingHeight;
      [[leftX,['รายการ','ขนาด','จำนวน'],leftWidths],[rightX,['รายการ','จำนวน'],rightWidths]].forEach(([x,headers,widths])=>{
        let cellX=x;
        headers.forEach((header,index)=>{
          doc.save().rect(cellX,headerY,widths[index],headerHeight).fillAndStroke(colors.green,colors.green).restore();
          drawText(header,cellX+4,headerY+4,widths[index]-8,7,true,'#ffffff');cellX+=widths[index];
        });
      });
      doc.y=headerY+headerHeight;
    };
    const drawCutRow=(leftItem,rightItem)=>{
      const leftName=leftItem?(leftItem.custom?leftItem.label:labels.get(leftItem.id)||leftItem.id):'';
      const rightName=rightItem?(rightItem.custom?rightItem.label:labels.get(rightItem.id)||rightItem.id):'';
      const leftCells=leftItem?[leftName||'-',leftItem.size||'-',leftItem.quantity||'-']:['','',''];
      const rightCells=rightItem?[rightName||'-',rightItem.quantity||'-']:['',''];
      const padding=2,fontSize=7;
      const leftHeight=Math.max(13,...leftCells.map((cell,index)=>measure(cell,leftWidths[index]-padding*2,fontSize)+padding*2));
      const rightHeight=Math.max(13,...rightCells.map((cell,index)=>measure(cell,rightWidths[index]-padding*2,fontSize)+padding*2));
      const rowHeight=Math.max(leftHeight,rightHeight);
      if(doc.y+rowHeight>maxY()){doc.addPage();drawCutHeaders()}
      const y=doc.y,leftX=doc.page.margins.left,rightX=leftX+halfWidth+gap;
      [[leftX,leftCells,leftWidths],[rightX,rightCells,rightWidths]].forEach(([startX,cells,widths])=>{
        let x=startX;
        cells.forEach((cell,index)=>{
          doc.save().rect(x,y,widths[index],rowHeight).fillAndStroke('#ffffff',colors.line).restore();
          if(cell)drawText(cell,x+padding,y+padding,widths[index]-padding*2,fontSize,false,colors.ink);
          x+=widths[index];
        });
      });
      doc.y=y+rowHeight;
    };
    const drawSingleSide=(items,isLeft)=>{
      const title=isLeft?'รายการ':'รายการอุปกรณ์เสริม';
      const headers=isLeft?['รายการ','ขนาด','จำนวน']:['รายการ','จำนวน'];
      const widths=isLeft?leftWidths:rightWidths;
      const sideX=doc.page.margins.left+(isLeft?0:halfWidth+gap);
      const drawHeader=()=>{
        const headingHeight=18,headerHeight=16;
        ensureRoom(headingHeight+headerHeight+13);
        const headingY=doc.y;
        doc.save().rect(sideX,headingY,halfWidth,headingHeight).fill(colors.pale).restore();
        drawText(title,sideX+7,headingY+4,halfWidth-14,8,true,colors.green);
        const headerY=headingY+headingHeight;
        let x=sideX;
        headers.forEach((header,index)=>{
          doc.save().rect(x,headerY,widths[index],headerHeight).fillAndStroke(colors.green,colors.green).restore();
          drawText(header,x+4,headerY+4,widths[index]-8,7,true,'#ffffff');x+=widths[index];
        });
        doc.y=headerY+headerHeight;
      };
      const drawRow=item=>{
        const name=item.custom?item.label:labels.get(item.id)||item.id;
        const cells=isLeft?[name||'-',item.size||'-',item.quantity||'-']:[name||'-',item.quantity||'-'];
        const padding=2,fontSize=7;
        const rowHeight=Math.max(13,...cells.map((cell,index)=>measure(cell,widths[index]-padding*2,fontSize)+padding*2));
        if(doc.y+rowHeight>maxY()){doc.addPage();drawHeader()}
        const y=doc.y;let x=sideX;
        cells.forEach((cell,index)=>{
          doc.save().rect(x,y,widths[index],rowHeight).fillAndStroke('#ffffff',colors.line).restore();
          drawText(cell,x+padding,y+padding,widths[index]-padding*2,fontSize,false,colors.ink);x+=widths[index];
        });
        doc.y=y+rowHeight;
      };
      if(!leftItems.length||!rightItems.length)drawHeader();
      items.forEach(item=>{
        drawRow(item);
      });
    };
    if(leftItems.length&&rightItems.length){
      drawCutHeaders();
      const pairedCount=Math.min(leftItems.length,rightItems.length);
      for(let index=0;index<pairedCount;index++)drawCutRow(leftItems[index],rightItems[index]);
      if(leftItems.length>pairedCount)drawSingleSide(leftItems.slice(pairedCount),true);
      if(rightItems.length>pairedCount)drawSingleSide(rightItems.slice(pairedCount),false);
    }else if(leftItems.length){
      drawSingleSide(leftItems,true);
    }else if(rightItems.length){
      drawSingleSide(rightItems,false);
    }
  }
  await sendPdf(res,filename,pdf);
}));

app.get('/api/projects/:id/survey', auth, asyncRoute(async (req,res) => {
  if (!(await canAccessProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [rows]=await pool.execute('SELECT s.*,u.full_name surveyor_name FROM project_site_surveys s LEFT JOIN users u ON u.id=s.surveyed_by WHERE s.project_id=?',[req.params.id]);
  const [photos]=await pool.execute('SELECT id,section_key,item_id,original_name,mime_type,uploaded_at FROM project_site_survey_photos WHERE project_id=? ORDER BY uploaded_at,id',[req.params.id]);
  const survey=rows[0]||{};
  survey.photos=photos.map(photo=>({...photo,url:`/api/site-survey-photos/${photo.id}/content`}));
  res.json({survey});
}));
app.put('/api/projects/:id/survey', auth, allow('field_worker','admin'), asyncRoute(async (req,res) => {
  if(!(await canWorkOnProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const fields=['site_area','roof_type','roof_condition','shading_condition','electrical_connection','inverter_location','cable_route','notes'];
  const values=fields.map(key=>String(req.body?.[key]||'').trim()||null);
  const fieldLimits=[200,150,10000,10000,10000,10000,10000,10000];
  if(values.some((value,index)=>value&&value.length>fieldLimits[index]))
    return res.status(400).json({error:'ข้อมูลแบบสำรวจยาวเกินกำหนด'});
  const submittedSections=req.body?.survey_sections;
  if(!Array.isArray(submittedSections)||submittedSections.length>30)
    return res.status(400).json({error:'รูปแบบหัวข้อแบบสำรวจไม่ถูกต้อง'});
  const surveySections=[];
  let totalItems=0;
  const surveyItemIds=new Set();
  for(const section of submittedSections){
    if(!section||typeof section!=='object'||Array.isArray(section))
      return res.status(400).json({error:'หัวข้อแบบสำรวจไม่ถูกต้อง'});
    const title=String(section?.title||'').trim();
    if(!title||title.length>120||!Array.isArray(section.items)||section.items.length>50)
      return res.status(400).json({error:'หัวข้อแบบสำรวจไม่ถูกต้อง'});
    const items=[];
    for(const item of section.items){
      if(!item||typeof item!=='object'||Array.isArray(item))
        return res.status(400).json({error:'หัวข้อย่อยแบบสำรวจไม่ถูกต้อง'});
      const label=String(item?.label||'').trim(),value=String(item?.value||'').trim();
      const side=item?.side===undefined?'left':item.side;
      const itemId=String(item?.id||'');
      totalItems++;
      if(!label||label.length>200||value.length>2000||typeof item?.checked!=='boolean'||!['left','right'].includes(side)||!/^[0-9a-f-]{36}$/i.test(itemId)||surveyItemIds.has(itemId)||totalItems>500)
        return res.status(400).json({error:'หัวข้อย่อยแบบสำรวจไม่ถูกต้อง'});
      surveyItemIds.add(itemId);
      items.push({id:itemId,label,side,checked:item.checked,value});
    }
    surveySections.push({title,items});
  }
  const sectionsJson=JSON.stringify(surveySections);
  const conn=await pool.getConnection();
  let removedSurveyPhotoFiles=[];
  try {
    await conn.beginTransaction();
    const [projects]=await conn.execute('SELECT workflow_status FROM projects WHERE id=? FOR UPDATE',[req.params.id]);
    if(!projects.length){await conn.rollback();return res.status(404).json({error:'Project not found'});}
    if(projects[0].workflow_status==='approved'){await conn.rollback();return res.status(409).json({error:'This project is closed for updates'});}
    await conn.execute('INSERT INTO project_site_surveys (project_id,site_area,roof_type,roof_condition,shading_condition,electrical_connection,inverter_location,cable_route,notes,survey_sections,surveyed_by,surveyed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW()) ON DUPLICATE KEY UPDATE site_area=COALESCE(VALUES(site_area),site_area),roof_type=COALESCE(VALUES(roof_type),roof_type),roof_condition=COALESCE(VALUES(roof_condition),roof_condition),shading_condition=COALESCE(VALUES(shading_condition),shading_condition),electrical_connection=COALESCE(VALUES(electrical_connection),electrical_connection),inverter_location=COALESCE(VALUES(inverter_location),inverter_location),cable_route=COALESCE(VALUES(cable_route),cable_route),notes=COALESCE(VALUES(notes),notes),survey_sections=VALUES(survey_sections),surveyed_by=VALUES(surveyed_by),surveyed_at=NOW()',[req.params.id,...values,sectionsJson,req.user.id]);
    const [photos]=await conn.execute("SELECT id,file_name FROM project_site_survey_photos WHERE project_id=? AND section_key='subitem' FOR UPDATE",[req.params.id]);
    const obsoletePhotos=photos.filter(photo=>!surveyItemIds.has(photo.item_id));
    if(obsoletePhotos.length){
      await conn.query(`DELETE FROM project_site_survey_photos WHERE project_id=? AND id IN (${obsoletePhotos.map(()=>'?').join(',')})`,[req.params.id,...obsoletePhotos.map(photo=>photo.id)]);
      removedSurveyPhotoFiles=obsoletePhotos.map(photo=>photo.file_name);
    }
    if(req.user.role==='field_worker'){
      await conn.execute("UPDATE projects SET assigned_worker_id=COALESCE(assigned_worker_id,?),workflow_status=IF(workflow_status='submitted','submitted','in_progress') WHERE id=?",[req.user.id,req.params.id]);
      await conn.execute('INSERT INTO project_responsibles (project_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE last_signed_at=NOW()',[req.params.id,req.user.id]);
    }
    await conn.commit();
  } catch(error){await conn.rollback();throw error;} finally {conn.release();}
  removedSurveyPhotoFiles.forEach(fileName=>fs.unlink(path.join(uploadDir,path.basename(fileName)),error=>{if(error&&error.code!=='ENOENT')console.error('Survey photo cleanup failed:',error.message)}));
  await audit(req.user.id,'SAVE_SITE_SURVEY','project',req.params.id,{role:req.user.role},req);
  res.json({message:'Site survey saved'});
}));
async function saveSurveyPhotoFiles(req,res,sectionKey,itemId=''){
  const isSubitem=sectionKey==='subitem';
  if((isSubitem&&!/^[0-9a-f-]{36}$/i.test(itemId))||(!isSubitem&&!['pv_layout','inverter_panel','route_line'].includes(sectionKey))){
    (req.files||[]).forEach(file=>fs.unlink(file.path,()=>{}));
    return res.status(400).json({error:'หัวข้อภาพสำรวจไม่ถูกต้อง'});
  }
  if(!(await canAccessProject(req.user,req.params.id))){
    (req.files||[]).forEach(file=>fs.unlink(file.path,()=>{}));
    return res.status(404).json({error:'ไม่พบโครงการ'});
  }
  const deletedRaw=req.body?.deleted_photo_ids||'[]';
  if(typeof deletedRaw!=='string'||deletedRaw.length>2000){
    (req.files||[]).forEach(file=>fs.unlink(file.path,()=>{}));
    return res.status(400).json({error:'รายการรูปที่ต้องการนำออกไม่ถูกต้อง'});
  }
  let deletedIds;
  try{deletedIds=JSON.parse(deletedRaw)}catch{
    (req.files||[]).forEach(file=>fs.unlink(file.path,()=>{}));
    return res.status(400).json({error:'รายการรูปที่ต้องการนำออกไม่ถูกต้อง'});
  }
  if(!Array.isArray(deletedIds)||deletedIds.length>30||deletedIds.some(id=>typeof id!=='string'||!(/^\d+$/).test(id))){
    (req.files||[]).forEach(file=>fs.unlink(file.path,()=>{}));
    return res.status(400).json({error:'รายการรูปที่ต้องการนำออกไม่ถูกต้อง'});
  }
  const files=req.files||[];
  if(!files.length&&!deletedIds.length)return res.status(400).json({error:'กรุณาเลือกรูปภาพหรือทำเครื่องหมายรูปที่ต้องการนำออก'});
  const conn=await pool.getConnection();
  let removedFiles=[];
  try{
    await conn.beginTransaction();
    const [projects]=await conn.execute('SELECT workflow_status FROM projects WHERE id=? FOR UPDATE',[req.params.id]);
    if(!projects.length){await conn.rollback();files.forEach(file=>fs.unlink(file.path,()=>{}));return res.status(404).json({error:'ไม่พบโครงการ'});}
    if(projects[0].workflow_status==='approved'){await conn.rollback();files.forEach(file=>fs.unlink(file.path,()=>{}));return res.status(409).json({error:'โครงการที่อนุมัติแล้วไม่สามารถแก้ไขรูปได้'});}
    if(isSubitem){
      const [surveyRows]=await conn.execute('SELECT survey_sections FROM project_site_surveys WHERE project_id=? FOR UPDATE',[req.params.id]);
      const savedSections=surveyRows[0]?.survey_sections;
      const parsedSections=typeof savedSections==='string'?JSON.parse(savedSections||'[]'):savedSections||[];
      if(!parsedSections.some(section=>Array.isArray(section.items)&&section.items.some(item=>item.id===itemId))){
        await conn.rollback();files.forEach(file=>fs.unlink(file.path,()=>{}));
        return res.status(404).json({error:'ไม่พบหัวข้อย่อยนี้ในแบบสำรวจที่บันทึกแล้ว'});
      }
    }
    let matched=[];
    if(deletedIds.length){
      const [rows]=await conn.query(`SELECT id,file_name FROM project_site_survey_photos WHERE project_id=? AND section_key=? AND item_id=? AND id IN (${deletedIds.map(()=>'?').join(',')}) FOR UPDATE`,[req.params.id,sectionKey,itemId,...deletedIds]);
      if(rows.length!==new Set(deletedIds).size){await conn.rollback();files.forEach(file=>fs.unlink(file.path,()=>{}));return res.status(400).json({error:'ไม่พบรูปที่ต้องการนำออก'});}
      matched=rows;
      await conn.query(`DELETE FROM project_site_survey_photos WHERE project_id=? AND section_key=? AND item_id=? AND id IN (${deletedIds.map(()=>'?').join(',')})`,[req.params.id,sectionKey,itemId,...deletedIds]);
    }
    const [[{photoCount}]]=await conn.execute('SELECT COUNT(*) AS photoCount FROM project_site_survey_photos WHERE project_id=? AND section_key=? AND item_id=?',[req.params.id,sectionKey,itemId]);
    if(photoCount+files.length>30){await conn.rollback();files.forEach(file=>fs.unlink(file.path,()=>{}));return res.status(400).json({error:'เพิ่มรูปได้ไม่เกิน 30 รูปต่อหัวข้อ'});}
    for(const file of files){
      await conn.execute('INSERT INTO project_site_survey_photos (project_id,section_key,item_id,file_name,original_name,mime_type,file_size,uploaded_by) VALUES (?,?,?,?,?,?,?,?)',[req.params.id,sectionKey,itemId,path.basename(file.filename),file.originalname.slice(0,255),file.mimetype,file.size,req.user.id]);
    }
    removedFiles=matched.map(row=>row.file_name);
    await conn.commit();
  }catch(error){
    await conn.rollback();
    files.forEach(file=>fs.unlink(file.path,()=>{}));
    throw error;
  }finally{conn.release();}
  removedFiles.forEach(fileName=>fs.unlink(path.join(uploadDir,path.basename(fileName)),error=>{if(error&&error.code!=='ENOENT')console.error('Survey photo cleanup failed:',error.message)}));
  await audit(req.user.id,'SAVE_SITE_SURVEY_PHOTOS','project',req.params.id,{sectionKey,itemId,uploaded:files.length,removed:removedFiles.length},req);
  res.json({message:'บันทึกรูปภาพสำรวจแล้ว'});
}
app.post('/api/projects/:id/survey/photos/:sectionKey', auth, allow('field_worker','admin'), upload.array('photos',8), verifyImageUploads, asyncRoute(async (req,res) => saveSurveyPhotoFiles(req,res,String(req.params.sectionKey))));
app.post('/api/projects/:id/survey/items/:itemId/photos', auth, allow('field_worker','admin'), upload.array('photos',8), verifyImageUploads, asyncRoute(async (req,res) => saveSurveyPhotoFiles(req,res,'subitem',String(req.params.itemId))));
app.get('/api/site-survey-photos/:id/content', auth, asyncRoute(async (req,res) => {
  const [rows]=await pool.execute('SELECT project_id,file_name,mime_type FROM project_site_survey_photos WHERE id=?',[req.params.id]);
  if(!rows.length)return res.status(404).json({error:'ไม่พบรูปภาพสำรวจ'});
  if(!(await canAccessProject(req.user,rows[0].project_id)))return res.status(404).json({error:'ไม่พบรูปภาพสำรวจ'});
  const filePath=path.join(uploadDir,path.basename(rows[0].file_name));
  if(!fs.existsSync(filePath))return res.status(404).json({error:'ไม่พบไฟล์รูปภาพสำรวจ'});
  res.setHeader('Cache-Control','private, max-age=60');
  res.type(rows[0].mime_type).sendFile(filePath);
}));
app.get('/api/equipment', auth, allow('admin'), asyncRoute(async (_req,res) => {
  const [rows]=await pool.query('SELECT * FROM equipment_catalog ORDER BY is_active DESC,equipment_name');
  res.json(rows);
}));
app.post('/api/equipment', auth, allow('admin'), asyncRoute(async (req,res) => {
  const name=String(req.body?.equipment_name||'').trim(),unit=String(req.body?.unit_name||'ชิ้น').trim();
  const price=Number(req.body?.unit_price);
  if(!name||name.length>200||!unit||unit.length>40||!Number.isFinite(price)||price<0)
    return res.status(400).json({error:'กรอกชื่ออุปกรณ์ หน่วยนับ และราคาต่อชิ้นให้ถูกต้อง'});
  const [r]=await pool.execute('INSERT INTO equipment_catalog(equipment_name,unit_name,unit_price) VALUES(?,?,?)',[name,unit,price]);
  await audit(req.user.id,'CREATE','equipment',r.insertId,{name,unit,price},req);
  res.status(201).json({id:r.insertId,message:'เพิ่มอุปกรณ์แล้ว'});
}));
app.put('/api/equipment/:id', auth, allow('admin'), asyncRoute(async (req,res) => {
  const name=String(req.body?.equipment_name||'').trim(),unit=String(req.body?.unit_name||'ชิ้น').trim();
  const price=Number(req.body?.unit_price),active=req.body?.is_active===false?false:true;
  if(!name||name.length>200||!unit||unit.length>40||!Number.isFinite(price)||price<0)
    return res.status(400).json({error:'กรอกชื่ออุปกรณ์ หน่วยนับ และราคาต่อชิ้นให้ถูกต้อง'});
  const [r]=await pool.execute('UPDATE equipment_catalog SET equipment_name=?,unit_name=?,unit_price=?,is_active=? WHERE id=?',[name,unit,price,active,req.params.id]);
  if(!r.affectedRows)return res.status(404).json({error:'ไม่พบอุปกรณ์'});
  await audit(req.user.id,'UPDATE','equipment',req.params.id,{name,unit,price,active},req);
  res.json({message:'บันทึกอุปกรณ์แล้ว'});
}));
app.post('/api/projects/:id/equipment', auth, allow('admin'), asyncRoute(async (req,res) => {
  const projectId=req.params.id,equipmentId=Number(req.body?.equipment_id),quantity=Number(req.body?.quantity);
  if(!Number.isInteger(equipmentId)||equipmentId<1||!Number.isFinite(quantity)||quantity<=0||quantity>1000000)
    return res.status(400).json({error:'เลือกอุปกรณ์และระบุจำนวนให้ถูกต้อง'});
  const [[project]]=await pool.execute('SELECT id FROM projects WHERE id=?',[projectId]);
  if(!project)return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[equipment]]=await pool.execute('SELECT * FROM equipment_catalog WHERE id=? AND is_active=TRUE',[equipmentId]);
  if(!equipment)return res.status(404).json({error:'ไม่พบอุปกรณ์หรืออุปกรณ์นี้ปิดใช้งานแล้ว'});
  let r;
  try {
    [r]=await pool.execute(`INSERT INTO project_equipment(project_id,equipment_id,equipment_name,unit_name,quantity,unit_price)
      VALUES(?,?,?,?,?,?)`,[projectId,equipment.id,equipment.equipment_name,equipment.unit_name,quantity,equipment.unit_price]);
  } catch(error) {
    if(error.code==='ER_DUP_ENTRY')return res.status(409).json({error:'อุปกรณ์นี้อยู่ในโครงการแล้ว กรุณาแก้ไขจำนวนในรายการเดิม'});
    throw error;
  }
  await audit(req.user.id,'ADD','project_equipment',r.insertId,{projectId,equipmentId,quantity},req);
  res.status(201).json({id:r.insertId,message:'เพิ่มอุปกรณ์ในโครงการแล้ว'});
}));
app.put('/api/projects/:projectId/equipment/:id', auth, allow('admin'), asyncRoute(async (req,res) => {
  const quantity=Number(req.body?.quantity),unitPrice=Number(req.body?.unit_price);
  if(!Number.isFinite(quantity)||quantity<=0||quantity>1000000||!Number.isFinite(unitPrice)||unitPrice<0)
    return res.status(400).json({error:'ระบุจำนวนและราคาต่อชิ้นให้ถูกต้อง'});
  const [r]=await pool.execute('UPDATE project_equipment SET quantity=?,unit_price=? WHERE id=? AND project_id=?',[quantity,unitPrice,req.params.id,req.params.projectId]);
  if(!r.affectedRows)return res.status(404).json({error:'ไม่พบรายการอุปกรณ์ในโครงการ'});
  await audit(req.user.id,'UPDATE','project_equipment',req.params.id,{quantity,unitPrice},req);
  res.json({message:'ปรับจำนวนและราคาแล้ว'});
}));
app.delete('/api/projects/:projectId/equipment/:id', auth, allow('admin'), asyncRoute(async (req,res) => {
  const [r]=await pool.execute('DELETE FROM project_equipment WHERE id=? AND project_id=?',[req.params.id,req.params.projectId]);
  if(!r.affectedRows)return res.status(404).json({error:'ไม่พบรายการอุปกรณ์ในโครงการ'});
  await audit(req.user.id,'DELETE','project_equipment',req.params.id,{},req);
  res.json({message:'นำอุปกรณ์ออกจากโครงการแล้ว'});
}));

app.put('/api/inspections/:id', auth, allow('field_worker'), asyncRoute(async (req,res) => {
  const {result,note} = req.body||{};
  if (!['pending','pass','fail','na'].includes(result)) return res.status(400).json({error:'Invalid inspection result'});
  const noteText=note==null?'':String(note);
  if (noteText.length>5000) return res.status(400).json({error:'หมายเหตุต้องไม่เกิน 5,000 ตัวอักษร'});
  const conn=await pool.getConnection();
  let projectId;
  try {
    await conn.beginTransaction();
    const [rows]=await conn.execute('SELECT pi.id,pi.project_id,p.workflow_status FROM project_inspections pi JOIN projects p ON p.id=pi.project_id WHERE pi.id=? FOR UPDATE',[req.params.id]);
    if (!rows[0]) { await conn.rollback(); return res.status(404).json({error:'Inspection item not found'}); }
    projectId=rows[0].project_id;
    if(!(await canWorkOnProject(req.user,projectId,conn))){await conn.rollback();return res.status(404).json({error:'ไม่พบโครงการ'});}
    if (!['unassigned','assigned','in_progress','changes_requested'].includes(rows[0].workflow_status)) { await conn.rollback(); return res.status(409).json({error:'This project is closed for inspection updates'}); }
    await conn.execute("UPDATE projects SET assigned_worker_id=COALESCE(assigned_worker_id,?),workflow_status='in_progress' WHERE id=?",[req.user.id,projectId]);
    await conn.execute('INSERT INTO project_responsibles (project_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE last_signed_at=NOW()',[projectId,req.user.id]);
    await conn.execute('UPDATE project_inspections SET result=?,note=?,inspected_by=?,inspected_at=NOW() WHERE id=?',[result,noteText||null,req.user.id,req.params.id]);
    await conn.commit();
  } catch(error) { await conn.rollback(); throw error; } finally { conn.release(); }
  await audit(req.user.id,'UPDATE_RESULT','inspection',req.params.id,{result,note:noteText||null,responsible_worker_id:req.user.id},req);
  res.json({message:'Inspection result saved and signed'});
}));

app.post('/api/inspections/:id/photos', auth, allow('field_worker'), upload.array('photos',8), verifyImageUploads, asyncRoute(async (req,res) => {
  const [rows] = await pool.execute('SELECT id,project_id FROM project_inspections WHERE id=?',[req.params.id]);
  if (!rows[0]) { (req.files||[]).forEach(f=>fs.unlink(f.path,()=>{})); return res.status(404).json({error:'ไม่พบรายการตรวจ'}); }
  if (!(await canWorkOnProject(req.user,rows[0].project_id))) { (req.files||[]).forEach(f=>fs.unlink(f.path,()=>{})); return res.status(403).json({error:'งานนี้แสดงให้ดูได้ แต่เพิ่มรูปได้เฉพาะพนักงานที่ได้รับมอบหมาย'}); }
  const [[project]]=await pool.execute('SELECT workflow_status FROM projects WHERE id=?',[rows[0].project_id]);
  if (!['unassigned','assigned','in_progress','changes_requested'].includes(project.workflow_status)) { (req.files||[]).forEach(f=>fs.unlink(f.path,()=>{})); return res.status(409).json({error:'โครงการถูกส่งตรวจแล้ว ไม่สามารถเพิ่มรูปได้'}); }
  if (!req.files || req.files.length === 0) return res.status(400).json({error:'กรุณาเลือกภาพก่อนบันทึก'});
  const saved=[];
  try {
    const driveConfigured=isDriveConfigured();
    for (const f of req.files) {
      let driveFile = null;
      if (driveConfigured) {
        try { driveFile = await uploadPhotoToDrive(f); }
        catch (driveError) { driveError.isDriveUpload = true; throw driveError; }
      }
      const fileName = driveFile?.name || path.basename(f.filename);
      const [r] = await pool.execute(`INSERT INTO inspection_photos
        (project_inspection_id,file_name,original_name,mime_type,file_size,drive_file_id,drive_web_view_link,uploaded_by)
        VALUES (?,?,?,?,?,?,?,?)`,
        [req.params.id,fileName,f.originalname,f.mimetype,f.size,driveFile?.id||null,driveFile?.webViewLink||null,req.user.id]);
      saved.push({id:r.insertId,driveFileId:driveFile?.id||null,url:`/api/photos/${r.insertId}/content`});
      if (driveFile) fs.unlink(f.path,()=>{});
    }
    const provider = driveConfigured ? 'Google Drive' : 'local storage';
    await audit(req.user.id,'UPLOAD_INSPECTION_PHOTO','inspection',req.params.id,{count:saved.length,provider},req);
    res.status(201).json({photos:saved,message:driveConfigured?'อัปโหลดรูปไปยัง Google Drive แล้ว':'บันทึกรูปหลักฐานแล้ว'});
  } catch (e) {
    (req.files||[]).forEach(f=>fs.unlink(f.path,()=>{}));
    if (!e.isDriveUpload) throw e;
    console.error('Google Drive upload failed:',e.message);
    res.status(502).json({error:'อัปโหลดรูปไป Google Drive ไม่สำเร็จ ตรวจสอบการตั้งค่า Service Account และสิทธิ์โฟลเดอร์ Drive'});
  }
}));

app.get('/api/photos/:id/content', auth, asyncRoute(async (req,res,next) => {
  const [rows]=await pool.execute(`SELECT ip.file_name,ip.mime_type,ip.drive_file_id,pi.project_id
    FROM inspection_photos ip JOIN project_inspections pi ON pi.id=ip.project_inspection_id WHERE ip.id=?`,[req.params.id]);
  if (!rows.length) return res.status(404).json({error:'ไม่พบรูปหลักฐาน'});
  if (!(await canAccessProject(req.user,rows[0].project_id)))
    return res.status(403).json({error:'คุณไม่มีสิทธิ์ดูรูปหลักฐานนี้'});
  res.setHeader('Cache-Control','private, max-age=60');
  res.type(rows[0].mime_type||'application/octet-stream');
  if (!rows[0].drive_file_id) return res.sendFile(path.basename(rows[0].file_name),{root:uploadDir});
  const driveResponse=await getDriveClient().files.get({fileId:rows[0].drive_file_id,alt:'media'},{responseType:'stream'});
  driveResponse.data.on('error',err=>{if(res.headersSent)res.destroy(err);else next(err)});
  driveResponse.data.pipe(res);
}));

app.put('/api/projects/:id/assignment', auth, allow('admin'), asyncRoute(async (req,res) => {
  const {assigned_worker_id}=req.body||{};
  if (assigned_worker_id) {
    const [worker]=await pool.execute("SELECT id FROM users WHERE id=? AND role='field_worker' AND is_active=TRUE",[assigned_worker_id]);
    if (!worker.length) return res.status(400).json({error:'เลือกพนักงานลงพื้นที่ที่ใช้งานได้'});
  }
  const [r]=await pool.execute("UPDATE projects SET assigned_worker_id=?,workflow_status=? WHERE id=? AND workflow_status IN ('unassigned','assigned','changes_requested')",[assigned_worker_id||null,assigned_worker_id?'assigned':'unassigned',req.params.id]);
  if (!r.affectedRows) return res.status(409).json({error:'ไม่พบโครงการ หรือโครงการอยู่ระหว่างตรวจรับแล้ว'});
  if(assigned_worker_id)await pool.execute('INSERT INTO project_responsibles (project_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE last_signed_at=NOW()',[req.params.id,assigned_worker_id]);
  await audit(req.user.id,'ASSIGN','project',req.params.id,{assigned_worker_id:assigned_worker_id||null},req);
  res.json({message:'มอบหมายโครงการแล้ว'});
}));
app.post('/api/projects/:id/submit', auth, allow('field_worker'), asyncRoute(async (req,res) => {
  if(!(await canWorkOnProject(req.user,req.params.id)))return res.status(404).json({error:'ไม่พบโครงการ'});
  const [[current]]=await pool.execute('SELECT workflow_status FROM projects WHERE id=?',[req.params.id]);
  if (!current) return res.status(404).json({error:'ไม่พบโครงการ'});
  if (!EDITABLE_WORKFLOW.includes(current.workflow_status))
    return res.status(409).json({error:'โครงการนี้ส่งตรวจรับหรือรับรองแล้ว ไม่สามารถส่งซ้ำได้'});
  const [[summary]]=await pool.execute("SELECT COUNT(*) total,SUM(result='pending') pending FROM project_inspections WHERE project_id=?",[req.params.id]);
  if (!summary.total || Number(summary.pending)>0) return res.status(409).json({error:'กรุณาบันทึกรายการตรวจให้ครบก่อนส่งตรวจ'});
  const [updated]=await pool.execute(`UPDATE projects SET assigned_worker_id=COALESCE(assigned_worker_id,?),workflow_status='submitted',status='in_progress'
    WHERE id=? AND workflow_status IN ('unassigned','assigned','in_progress','changes_requested')`,[req.user.id,req.params.id]);
  if (!updated.affectedRows) return res.status(409).json({error:'โครงการนี้ส่งตรวจรับหรือรับรองแล้ว ไม่สามารถส่งซ้ำได้'});
  await pool.execute('INSERT INTO project_responsibles (project_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE last_signed_at=NOW()',[req.params.id,req.user.id]);
  await audit(req.user.id,'SUBMIT_FOR_REVIEW','project',req.params.id,{responsible_worker_id:req.user.id},req);
  res.json({message:'ส่งโครงการให้ผู้ดูแลตรวจรับแล้ว'});
}));
app.post('/api/projects/:id/review', auth, allow('admin'), asyncRoute(async (req,res) => {
  const {decision,note}=req.body||{};
  if (!['approved','changes_requested'].includes(decision)) return res.status(400).json({error:'เลือกผลการตรวจรับไม่ถูกต้อง'});
  if (note!=null&&String(note).length>2000) return res.status(400).json({error:'หมายเหตุต้องไม่เกิน 2,000 ตัวอักษร'});
  const [rows]=await pool.execute(
    decision==='changes_requested'
      ? "SELECT id FROM projects WHERE id=? AND workflow_status<>'changes_requested'"
      : "SELECT id FROM projects WHERE id=? AND workflow_status='submitted'",
    [req.params.id]
  );
  if (!rows.length) return res.status(409).json({error:decision==='changes_requested'?'โครงการนี้ถูกส่งกลับแก้ไขแล้ว':'โครงการนี้ยังไม่ได้ส่งให้ตรวจรับ'});
  await pool.execute('UPDATE projects SET workflow_status=?,status=?,review_note=? WHERE id=?',[decision,decision==='approved'?'completed':'in_progress',decision==='changes_requested'?(note||null):null,req.params.id]);
  await audit(req.user.id,decision==='approved'?'APPROVE_PROJECT':'REQUEST_PROJECT_CHANGES','project',req.params.id,{note:note||null},req);
  res.json({message:decision==='approved'?'รับรองโครงการเรียบร้อย':'ส่งโครงการกลับให้แก้ไข'});
}));

app.get('/api/categories', auth, asyncRoute(async (_,res) => {
  const [rows] = await pool.query(`SELECT c.*,COUNT(i.id) item_count FROM inspection_categories c
    LEFT JOIN inspection_items i ON i.category_id=c.id AND i.is_active=TRUE
    GROUP BY c.id ORDER BY c.sort_order,c.id`);
  res.json(rows);
}));
app.post('/api/categories', auth, allow('admin'), asyncRoute(async (req,res) => {
  const name=String(req.body?.category_name??'').trim(),description=String(req.body?.description??'').trim();
  if (!name) return res.status(400).json({error:'กรอกชื่อหมวดหมู่'});
  if (name.length>150||description.length>5000) return res.status(400).json({error:'ชื่อหมวดหมู่ต้องไม่เกิน 150 ตัวอักษร'});
  const [r]=await pool.execute('INSERT INTO inspection_categories(category_name,description) VALUES (?,?)',[name,description||null]);
  await audit(req.user.id,'CREATE','category',r.insertId,{category_name:name},req);
  res.status(201).json({id:r.insertId});
}));
app.post('/api/items', auth, allow('admin'), asyncRoute(async (req,res) => {
  const {category_id,is_required}=req.body||{};
  const itemCode=String(req.body?.item_code??'').trim(),itemName=String(req.body?.item_name??'').trim();
  const guidance=String(req.body?.inspection_guidance??'').trim(),criteria=String(req.body?.acceptance_criteria??'').trim();
  if (!category_id || !itemName) return res.status(400).json({error:'เลือกหมวดหมู่และกรอกชื่อรายการ'});
  if (itemCode.length>50||itemName.length>255||guidance.length>5000||criteria.length>5000)
    return res.status(400).json({error:'ข้อมูลรายการตรวจยาวเกินกำหนด (รหัส ≤ 50, ชื่อ ≤ 255 ตัวอักษร)'});
  const [categories]=await pool.execute('SELECT id FROM inspection_categories WHERE id=?',[category_id]);
  if (!categories.length) return res.status(400).json({error:'ไม่พบหมวดหมู่ที่เลือก'});
  const [r]=await pool.execute(`INSERT INTO inspection_items
    (category_id,item_code,item_name,inspection_guidance,acceptance_criteria,is_required) VALUES (?,?,?,?,?,?)`,
    [category_id,itemCode||null,itemName,guidance||null,criteria||null,is_required===false||is_required==='false'?false:true]);
  await audit(req.user.id,'CREATE','inspection_item',r.insertId,{item_name:itemName},req);
  res.status(201).json({id:r.insertId});
}));

app.get('/api/users', auth, allow('admin'), asyncRoute(async (_,res) => {
  const [rows]=await pool.query(`SELECT id,full_name,email,role,is_active,approval_status,created_at,last_seen_at,
    IF(last_seen_at >= DATE_SUB(NOW(), INTERVAL 90 SECOND),'online','offline') presence
    FROM users ORDER BY role,full_name`);
  res.json(rows);
}));
app.get('/api/workers', auth, allow('admin'), asyncRoute(async (_,res) => {
  const [rows]=await pool.query("SELECT id,full_name,email FROM users WHERE role='field_worker' AND is_active=TRUE ORDER BY full_name");
  res.json(rows);
}));
app.post('/api/users', auth, allow('admin'), asyncRoute(async (req,res) => {
  const {role}=req.body||{};
  const full_name=String(req.body?.full_name??'').trim(),email=String(req.body?.email??'').trim().toLowerCase(),password=String(req.body?.password??'');
  if (!full_name || !email || !password || password.length<10 || !['admin','field_worker'].includes(role))
    return res.status(400).json({error:'กรอกข้อมูลให้ครบ รหัสผ่านอย่างน้อย 10 ตัวอักษร และเลือกบทบาทให้ถูกต้อง'});
  if (full_name.length>150||email.length>190||!/^\S+@\S+\.\S+$/.test(email)||password.length>128)
    return res.status(400).json({error:'ชื่อต้องไม่เกิน 150 ตัวอักษร อีเมลต้องอยู่ในรูปแบบที่ถูกต้อง และรหัสผ่านไม่เกิน 128 ตัวอักษร'});
  const hash=await bcrypt.hash(password,12);
  const [r]=await pool.execute('INSERT INTO users(full_name,email,password_hash,role) VALUES (?,?,?,?)',[full_name,email,hash,role]);
  await audit(req.user.id,'CREATE','user',r.insertId,{email,role},req);
  res.status(201).json({id:r.insertId});
}));

app.patch('/api/users/:id/approval', auth, allow('admin'), asyncRoute(async (req,res) => {
  const targetId=Number(req.params.id),decision=req.body?.decision;
  if (!Number.isSafeInteger(targetId)||targetId<=0||!['approved','rejected'].includes(decision))
    return res.status(400).json({error:'ข้อมูลการอนุมัติไม่ถูกต้อง'});
  const [rows]=await pool.execute('SELECT id,email,role,approval_status FROM users WHERE id=?',[targetId]);
  if (!rows.length) return res.status(404).json({error:'ไม่พบบัญชีผู้ใช้งาน'});
  const target=rows[0];
  if (target.role!=='field_worker') return res.status(400).json({error:'อนุมัติได้เฉพาะบัญชีพนักงานลงพื้นที่'});
  if (target.approval_status!=='pending') return res.status(409).json({error:'คำขอนี้ได้รับการพิจารณาแล้ว'});
  await pool.execute('UPDATE users SET approval_status=?,is_active=? WHERE id=?',[decision,decision==='approved',targetId]);
  await audit(req.user.id,decision==='approved'?'APPROVE_USER':'REJECT_USER','user',targetId,{email:target.email},req);
  res.json({message:decision==='approved'?'อนุมัติบัญชีแล้ว':'ไม่อนุมัติคำขอแล้ว'});
}));

app.delete('/api/users/:id', auth, allow('admin'), asyncRoute(async (req,res) => {
  const targetId=Number(req.params.id);
  if (!Number.isSafeInteger(targetId)||targetId<=0) return res.status(400).json({error:'รหัสผู้ใช้งานไม่ถูกต้อง'});
  if (targetId===Number(req.user.id)) return res.status(400).json({error:'ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้'});
  const conn=await pool.getConnection();
  let deletedUser,unassignedProjects=0;
  try {
    await conn.beginTransaction();
    const [admins]=await conn.query("SELECT id FROM users WHERE role='admin' AND is_active=TRUE FOR UPDATE");
    const [targets]=await conn.execute('SELECT id,full_name,email,role,is_active FROM users WHERE id=? FOR UPDATE',[targetId]);
    if (!targets.length) {
      await conn.rollback();
      return res.status(404).json({error:'ไม่พบบัญชีผู้ใช้งาน'});
    }
    deletedUser=targets[0];
    if (deletedUser.role==='admin'&&deletedUser.is_active&&admins.length<=1) {
      await conn.rollback();
      return res.status(409).json({error:'ไม่สามารถลบผู้ดูแลระบบคนสุดท้ายได้'});
    }
    if (deletedUser.role==='field_worker') {
      const [unassigned]=await conn.execute(`UPDATE projects SET assigned_worker_id=NULL,
        workflow_status=CASE WHEN workflow_status IN ('assigned','in_progress','changes_requested') THEN 'unassigned' ELSE workflow_status END
        WHERE assigned_worker_id=?`,[targetId]);
      unassignedProjects=unassigned.affectedRows;
    }
    await conn.execute('DELETE FROM users WHERE id=?',[targetId]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await audit(req.user.id,'DELETE','user',targetId,{email:deletedUser.email,role:deletedUser.role,projects_unassigned:unassignedProjects},req);
  res.json({message:'ลบบัญชีผู้ใช้งานแล้ว',projects_unassigned:unassignedProjects});
}));

app.get('/api/projects/:id/report.pdf', auth, allow('admin'), asyncRoute(async (req,res) => {
  if (!(await canAccessProject(req.user,req.params.id))) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [projects]=await pool.execute("SELECT p.*,w.full_name assigned_worker_name,(SELECT GROUP_CONCAT(DISTINCT ru.full_name ORDER BY ru.full_name SEPARATOR ', ') FROM project_responsibles pr JOIN users ru ON ru.id=pr.user_id WHERE pr.project_id=p.id) responsible_names FROM projects p LEFT JOIN users w ON w.id=p.assigned_worker_id WHERE p.id=?",[req.params.id]);
  if (!projects[0]) return res.status(404).json({error:'ไม่พบโครงการ'});
  const [equipment]=await pool.execute('SELECT equipment_name,unit_name,quantity,unit_price FROM project_equipment WHERE project_id=? ORDER BY equipment_name,id',[req.params.id]);
  const p=projects[0];
  const reportFilename=`equipment-quotation-${p.project_code}.pdf`;
  const pdf=createPdf({size:'A4',margin:42,bufferPages:true}),doc=pdf.doc;
  doc.fontSize(18);
  writePdfText(doc,'รายการอุปกรณ์และสรุปราคา',{align:'center'});
  doc.moveDown(0.8).fontSize(11);
  writePdfText(doc,`โครงการ: ${p.project_name}`);
  writePdfText(doc,`รหัสโครงการ: ${p.project_code}`);
  writePdfText(doc,`ลูกค้า: ${p.customer_name||'-'}`);
  writePdfText(doc,`สถานที่ติดตั้ง: ${p.site_address||'-'}`);
  const responsibleLabel=String.fromCodePoint(0x0e1c,0x0e39,0x0e49,0x0e23,0x0e31,0x0e1a,0x0e1c,0x0e34,0x0e14,0x0e0a,0x0e2d,0x0e1a,0x0e42,0x0e04,0x0e23,0x0e07,0x0e01,0x0e32,0x0e23,0x003a,0x0020);
  writePdfText(doc,`${responsibleLabel}${p.responsible_names||p.assigned_worker_name||'-'}`);
  writePdfText(doc,`วันที่จัดทำ: ${formatPdfDate()}`);
  doc.moveDown(1);
  const tableX=42,tableWidth=511;
  const columns=[{x:50,width:250,align:'left'},{x:306,width:55,align:'right'},{x:368,width:78,align:'right'},{x:454,width:91,align:'right'}];
  const drawCell=(text,column,y,fontSize=9,singleLine=true)=>{
    const runs=splitThaiRuns(text);
    const fontFor=run=>pdfFontFor(run);
    const measure=size=>runs.reduce((sum,run)=>{doc.font(fontFor(run)).fontSize(size);return sum+doc.widthOfString(run)},0);
    while(fontSize>7&&measure(fontSize)>column.width)fontSize-=0.5;
    let x=column.align==='right'?column.x+column.width-measure(fontSize):column.x;
    for(const run of runs){
      doc.font(fontFor(run)).fontSize(fontSize).fillColor('#192a22');
      doc.text(run,x,y,{lineBreak:false});
      x+=doc.widthOfString(run);
    }
  };
  const drawTableHeader=y=>{
    doc.save().rect(tableX,y-5,tableWidth,25).fill('#e5f3f5').restore();
    drawCell('รายการอุปกรณ์',columns[0],y,9);
    drawCell('จำนวน',columns[1],y,9);
    drawCell('ราคาต่อหน่วย',columns[2],y,9);
    drawCell('รวม (บาท)',columns[3],y,9);
    return y+25;
  };
  let y=drawTableHeader(doc.y),grandTotal=0;
  if(!equipment.length){
    drawCell('ยังไม่มีรายการอุปกรณ์',columns[0],y+6);
    y+=30;
  }
  for(const row of equipment){
    const name=`${row.equipment_name} (${row.unit_name})`;
    doc.font(pdfFonts.thai.regular).fontSize(9);
    const nameHeight=doc.heightOfString(name,{width:columns[0].width});
    const rowHeight=Math.max(27,nameHeight+10);
    if(y+rowHeight>745){doc.addPage();y=drawTableHeader(50);}
    const quantity=Number(row.quantity),unitPrice=Number(row.unit_price),lineTotal=quantity*unitPrice;
    grandTotal+=lineTotal;
    drawCell(name,columns[0],y+6,9,false);
    drawCell(quantity.toLocaleString('en-US',{maximumFractionDigits:2}),columns[1],y+6);
    drawCell(unitPrice.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),columns[2],y+6);
    drawCell(lineTotal.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),columns[3],y+6);
    y+=rowHeight;
    doc.moveTo(tableX,y).lineTo(tableX+tableWidth,y).strokeColor('#d7e5e8').stroke();
  }
  if(y+38>745){doc.addPage();y=50;}
  doc.save().rect(tableX,y,tableWidth,32).fill('#eaf5f6').restore();
  drawCell('ยอดรวมทั้งสิ้น',columns[0],y+9,11);
  drawCell(`${grandTotal.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})} บาท`,columns[3],y+9,11);
  y+=48;
  if(y<750){doc.font(pdfFonts.thai.regular).fontSize(8).fillColor('#192a22');doc.text('ราคานี้คำนวณจากจำนวนและราคาต่อหน่วยของรายการอุปกรณ์ข้างต้น',tableX,y,{width:tableWidth});}
  await sendPdf(res,reportFilename,pdf);
}));

app.use('/api', (_req,res) => res.status(404).json({error:'ไม่พบ API ที่เรียกใช้'}));
app.use((err,req,res,next) => {
  if (res.headersSent) { console.error(err); req.socket?.destroy(); return; }
  if (err instanceof multer.MulterError) {
    const messages={LIMIT_FILE_SIZE:'รูปมีขนาดเกิน 8 MB',LIMIT_UNEXPECTED_FILE:'อัปโหลดได้ไม่เกิน 8 รูปต่อครั้ง',LIMIT_FILE_COUNT:'อัปโหลดได้ไม่เกิน 8 รูปต่อครั้ง'};
    return res.status(400).json({error:messages[err.code]||err.message});
  }
  if (err.message==='รองรับเฉพาะ JPG, PNG หรือ WEBP') return res.status(400).json({error:err.message});
  if (err.type==='entity.parse.failed') return res.status(400).json({error:'รูปแบบข้อมูล JSON ไม่ถูกต้อง'});
  if (err.type==='entity.too.large') return res.status(413).json({error:'ข้อมูลที่ส่งมีขนาดใหญ่เกินไป'});
  if (err.code==='ER_DUP_ENTRY') return res.status(409).json({error:'ข้อมูลซ้ำ เช่น รหัสโครงการหรืออีเมล'});
  // Safety net: database rejections caused by bad client input should be 400, not 500.
  if (['ER_DATA_TOO_LONG','ER_NO_REFERENCED_ROW_2','ER_TRUNCATED_WRONG_VALUE','ER_TRUNCATED_WRONG_VALUE_FOR_FIELD','ER_WARN_DATA_OUT_OF_RANGE','ER_BAD_NULL_ERROR'].includes(err.code)) {
    console.warn('Rejected invalid input:',err.code);
    return res.status(400).json({error:'ข้อมูลที่ส่งมาไม่ถูกต้องหรือยาวเกินกำหนด'});
  }
  console.error(err);
  res.status(500).json({error:'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์'});
});
async function ensureColumn(table,column,definition){
  const [[{found}]]=await pool.query('SELECT COUNT(*) AS found FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',[table,column]);
  if(!found){console.log(`Migrating: adding ${table}.${column}`);await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`)}
}
async function connectWithRetry(attempts=IS_SERVERLESS?2:15,delayMs=IS_SERVERLESS?250:3000){
  for(let attempt=1;;attempt++){
    try{await pool.query('SELECT 1');return}
    catch(error){
      if(attempt>=attempts)throw error;
      console.warn(`Database not ready (${error.code||error.message}); retry ${attempt}/${attempts-1} in ${delayMs}ms`);
      await new Promise(resolve=>setTimeout(resolve,delayMs));
    }
  }
}
function initializeDatabase() {
  if (!databaseReadyPromise) {
    databaseReadyPromise = runDatabaseMigrations().catch(error => {
      databaseReadyPromise = null;
      throw error;
    });
  }
  return databaseReadyPromise;
}
async function runDatabaseMigrations(){
  await connectWithRetry();
  // Columns added by later versions: older databases are upgraded automatically (idempotent).
  await ensureColumn('users','profile_image','VARCHAR(255) NULL');
  await ensureColumn('users','approval_status',"ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved'");
  await ensureColumn('users','last_seen_at','DATETIME NULL');
  await ensureColumn('projects','site_map_url','VARCHAR(2048) NULL');
  await ensureColumn('projects','site_latitude','DECIMAL(10,7) NULL');
  await ensureColumn('projects','site_longitude','DECIMAL(10,7) NULL');
  await ensureColumn('inspection_photos','drive_file_id','VARCHAR(255) NULL');
  await ensureColumn('inspection_photos','drive_web_view_link','TEXT NULL');
  await pool.query("CREATE TABLE IF NOT EXISTS project_site_surveys (project_id BIGINT UNSIGNED PRIMARY KEY,site_area VARCHAR(200),roof_type VARCHAR(150),roof_condition TEXT,shading_condition TEXT,electrical_connection TEXT,inverter_location TEXT,cable_route TEXT,notes TEXT,survey_sections JSON NULL,surveyed_by BIGINT UNSIGNED,surveyed_at DATETIME,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_survey_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_survey_user FOREIGN KEY (surveyed_by) REFERENCES users(id) ON DELETE SET NULL)");
  const [[{columnCount}]]=await pool.query("SELECT COUNT(*) AS columnCount FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='project_site_surveys' AND column_name='survey_sections'");
  if(!columnCount)await pool.query('ALTER TABLE project_site_surveys ADD COLUMN survey_sections JSON NULL');
  await pool.query("CREATE TABLE IF NOT EXISTS project_site_survey_photos (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,project_id BIGINT UNSIGNED NOT NULL,section_key VARCHAR(40) NOT NULL,item_id VARCHAR(64) NOT NULL DEFAULT '',file_name VARCHAR(255) NOT NULL,original_name VARCHAR(255) NOT NULL,mime_type VARCHAR(80) NOT NULL,file_size INT UNSIGNED NOT NULL,uploaded_by BIGINT UNSIGNED,uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_survey_photos_project_section(project_id,section_key),INDEX idx_survey_photos_project_item(project_id,item_id),CONSTRAINT fk_survey_photo_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_survey_photo_user FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE SET NULL)");
  const [[{itemIdColumnCount}]]=await pool.query("SELECT COUNT(*) AS itemIdColumnCount FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='project_site_survey_photos' AND column_name='item_id'");
  if(!itemIdColumnCount){
    await pool.query("ALTER TABLE project_site_survey_photos ADD COLUMN item_id VARCHAR(64) NOT NULL DEFAULT '' AFTER section_key");
    await pool.query('ALTER TABLE project_site_survey_photos ADD INDEX idx_survey_photos_project_item(project_id,item_id)');
  }
  await pool.query("CREATE TABLE IF NOT EXISTS project_responsibles (project_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,first_signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,last_signed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(project_id,user_id),CONSTRAINT fk_responsibles_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_responsibles_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
  await pool.query("CREATE TABLE IF NOT EXISTS project_equipment_cut_sheets (project_id BIGINT UNSIGNED PRIMARY KEY,items JSON NOT NULL,updated_by BIGINT UNSIGNED,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_cut_sheet_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_cut_sheet_user FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS project_assigned_equipment_cut_sheets (project_id BIGINT UNSIGNED NOT NULL,assignee ENUM('contractor','installer') NOT NULL,items JSON NOT NULL,updated_by BIGINT UNSIGNED,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,PRIMARY KEY(project_id,assignee),CONSTRAINT fk_assigned_cut_sheet_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_assigned_cut_sheet_user FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS project_boqs (project_id BIGINT UNSIGNED PRIMARY KEY,items JSON NOT NULL,template_version TINYINT UNSIGNED NOT NULL DEFAULT 1,updated_by BIGINT UNSIGNED,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_project_boq_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_project_boq_user FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL)");
  await ensureColumn('project_boqs','template_version','TINYINT UNSIGNED NOT NULL DEFAULT 0');
  const [outdatedBoqs]=await pool.query(`SELECT b.project_id,b.items,p.workflow_status
    FROM project_boqs b JOIN projects p ON p.id=b.project_id WHERE b.template_version=0`);
  for(const boq of outdatedBoqs){
    const items=typeof boq.items==='string'?JSON.parse(boq.items):boq.items;
    if(!Array.isArray(items))throw new Error(`Invalid BOQ items for project ${boq.project_id}`);
    if(boq.workflow_status!=='approved'){
      const existingIds=new Set(items.map(item=>String(item?.id||'')));
      items.forEach(item=>{if(item.category==='อุปกรณ์งานระบบไฟฟ้า')item.category='อุปกรณ์เดินระบบไฟฟ้า'});
      projectBoqTemplateAdditions.forEach(item=>{
        if(!existingIds.has(item.id)){
          items.push({...item});
          existingIds.add(item.id);
        }
      });
      if(items.length>250)throw new Error(`BOQ template update exceeds the item limit for project ${boq.project_id}`);
      await pool.execute('UPDATE project_boqs SET items=?,template_version=1 WHERE project_id=? AND template_version=0',[JSON.stringify(items),boq.project_id]);
    }else{
      await pool.execute('UPDATE project_boqs SET template_version=1 WHERE project_id=? AND template_version=0',[boq.project_id]);
    }
  }
  await pool.query('ALTER TABLE project_boqs ALTER COLUMN template_version SET DEFAULT 1');
  await pool.query("CREATE TABLE IF NOT EXISTS project_lifecycle (project_id BIGINT UNSIGNED PRIMARY KEY,data JSON NOT NULL,updated_by BIGINT UNSIGNED,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_lifecycle_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_lifecycle_user FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS project_tracking (project_id BIGINT UNSIGNED PRIMARY KEY,data JSON NOT NULL,updated_by BIGINT UNSIGNED,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,CONSTRAINT fk_tracking_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,CONSTRAINT fk_tracking_user FOREIGN KEY(updated_by) REFERENCES users(id) ON DELETE SET NULL)");
  await pool.query("CREATE TABLE IF NOT EXISTS calendar_events (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,project_id BIGINT UNSIGNED NULL,title VARCHAR(200) NOT NULL,event_date DATE NOT NULL,event_time TIME NULL,note VARCHAR(2000) NOT NULL DEFAULT '',created_by BIGINT UNSIGNED,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_calendar_events_date(event_date),CONSTRAINT fk_calendar_event_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL,CONSTRAINT fk_calendar_event_user FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL)");
  await pool.query('INSERT IGNORE INTO project_responsibles(project_id,user_id) SELECT id,assigned_worker_id FROM projects WHERE assigned_worker_id IS NOT NULL');
  await pool.query('INSERT IGNORE INTO project_responsibles(project_id,user_id) SELECT DISTINCT project_id,inspected_by FROM project_inspections WHERE inspected_by IS NOT NULL');
  await pool.query('INSERT IGNORE INTO project_responsibles(project_id,user_id) SELECT project_id,surveyed_by FROM project_site_surveys WHERE surveyed_by IS NOT NULL');
}
process.on('unhandledRejection',reason=>console.error('Unhandled promise rejection:',reason));
module.exports = app;
if (!IS_SERVERLESS) {
  initializeDatabase().then(() => {
    const server=app.listen(PORT,()=>console.log(`Solar Inspection System running at http://localhost:${PORT}`));
    let shuttingDown=false;
    const shutdown=signal=>{
      if(shuttingDown)return;shuttingDown=true;
      console.log(`${signal} received, shutting down...`);
      setTimeout(()=>process.exit(1),10000).unref();
      server.close(()=>pool.end().finally(()=>process.exit(0)));
    };
    ['SIGTERM','SIGINT'].forEach(signal=>process.on(signal,()=>shutdown(signal)));
  }).catch(error=>{console.error('Database migration failed:',error);process.exit(1)});
}
