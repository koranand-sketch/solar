/* Integration smoke test for the Solar Inspection System.
 * Usage: PROJECT_DIR=/path BASE_URL=http://127.0.0.1:3100 UPLOAD_DIR=/path/uploads node smoke.js
 * Expects an empty database created from schema.sql and a running server.
 */
const path = require('path');
const fs = require('fs');
const PROJECT_DIR = process.env.PROJECT_DIR;
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const UPLOAD_DIR = process.env.UPLOAD_DIR;
const need = m => require(path.join(PROJECT_DIR, 'node_modules', m));
const mysql = need('mysql2/promise');
const bcrypt = need('bcryptjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PNG_ALT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfoAAAAASUVORK5CYII=', 'base64');
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : extra ? '  -> ' + extra : ''}`); };

async function call(method, url, { token, json, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (raw !== undefined) { headers['Content-Type'] = 'application/json'; body = raw; }
  if (form) body = form;
  let res;
  try { res = await fetch(BASE + url, { method, headers, body }); }
  catch (e) { return { status: 0, error: e.message, headers: new Headers(), body: null, buf: Buffer.alloc(0) }; }
  const buf = Buffer.from(await res.arrayBuffer());
  const type = res.headers.get('content-type') || '';
  if (process.env.SAVE_PDF_DIR && url.includes('.pdf') && res.status === 200) fs.writeFileSync(path.join(process.env.SAVE_PDF_DIR, url.split('/').slice(-1)[0].replace(/[^a-z.-]/gi,'_')), buf);
  let parsed = null;
  if (type.includes('json')) { try { parsed = JSON.parse(buf.toString('utf8')); } catch { parsed = null; } }
  return { status: res.status, headers: res.headers, body: parsed, buf, type };
}
const isPdf = r => r.status === 200 && r.buf.slice(0, 5).toString() === '%PDF-' && r.buf.slice(-16).toString().includes('%%EOF');

(async () => {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'solar_user',
    password: process.env.DB_PASSWORD || 'testpass123',
    database: process.env.DB_NAME || 'solar_inspection'
  });
  const adminHash = await bcrypt.hash('AdminPassw0rd!', 10);
  await db.execute("INSERT INTO users(full_name,email,password_hash,role) VALUES ('ผู้ดูแล ทดสอบ','admin@test.local',?,'admin')", [adminHash]);

  // ---- A. basics / auth
  let r = await call('GET', '/api/health');
  check('health endpoint returns ok', r.status === 200 && r.body?.status === 'ok', JSON.stringify(r.body));
  check('security headers present (nosniff)', r.headers.get('x-content-type-options') === 'nosniff');
  r = await call('POST', '/api/auth/login', { json: { email: 'admin@test.local', password: 'AdminPassw0rd!' } });
  check('login without portal -> 400', r.status === 400);
  r = await call('POST', '/api/auth/login', { json: { email: 'admin@test.local', password: 'AdminPassw0rd!', portal: 'reviewer' } });
  check('admin login (reviewer portal)', r.status === 200 && r.body?.token);
  let admin = r.body?.token;
  r = await call('GET', '/api/auth/me', { token: admin });
  check('profile endpoint returns current user without password data', r.status === 200 && r.body?.user?.email === 'admin@test.local' && !('password_hash' in (r.body?.user || {})));
  r = await call('GET', '/api/auth/profile/avatar', { token: admin });
  check('profile avatar is not available before upload -> 404', r.status === 404);
  r = await call('PUT', '/api/auth/profile', { token: admin, json: { full_name: 'ผู้ดูแลแก้ไข', email: 'admin@test.local' } });
  check('user can update own profile name', r.status === 200 && r.body?.user?.name === 'ผู้ดูแลแก้ไข');
  r = await call('PUT', '/api/auth/profile', { token: admin, json: { full_name: 'ผู้ดูแล', email: 'invalid' } });
  check('profile rejects invalid email -> 400', r.status === 400);
  r = await call('PUT', '/api/auth/profile', { token: admin, json: { full_name: 'ผู้ดูแล', email: 'admin@test.local', current_password: 'wrong-password', new_password: 'NewAdminPass123' } });
  check('profile rejects incorrect current password -> 400', r.status === 400);
  const profileForm = new FormData();
  profileForm.set('full_name', 'ผู้ดูแลแก้ไข');
  profileForm.set('email', 'admin@test.local');
  profileForm.set('avatar', new Blob([PNG], { type: 'image/png' }), 'avatar.png');
  r = await call('PUT', '/api/auth/profile', { token: admin, form: profileForm });
  check('user uploads own profile avatar', r.status === 200 && r.body?.user?.has_avatar === true);
  r = await call('GET', '/api/auth/profile/avatar', { token: admin });
  check('uploaded profile avatar is returned as a fresh image', r.status === 200 && r.type.startsWith('image/') && r.buf.equals(PNG) && r.headers.get('cache-control') === 'private, no-store');
  const secondProfileForm = new FormData();
  secondProfileForm.set('full_name', 'ผู้ดูแลแก้ไข');
  secondProfileForm.set('email', 'admin@test.local');
  secondProfileForm.set('avatar', new Blob([PNG_ALT], { type: 'image/png' }), 'avatar-second.png');
  r = await call('PUT', '/api/auth/profile', { token: admin, form: secondProfileForm });
  check('user can replace profile avatar more than once', r.status === 200 && r.body?.user?.has_avatar === true);
  r = await call('GET', '/api/auth/profile/avatar', { token: admin });
  check('second profile avatar upload replaces cached first image', r.status === 200 && r.buf.equals(PNG_ALT) && r.headers.get('cache-control') === 'private, no-store');
  r = await call('PUT', '/api/auth/profile', { token: admin, json: { full_name: 'ผู้ดูแลแก้ไข', email: 'admin@test.local', current_password: 'AdminPassw0rd!', new_password: 'NewAdminPass123' } });
  check('user changes password after confirming current password', r.status === 200);
  r = await call('POST', '/api/auth/login', { json: { email: 'admin@test.local', password: 'NewAdminPass123', portal: 'reviewer' } });
  check('new profile password can log in', r.status === 200 && r.body?.token);
  admin = r.body?.token || admin;
  r = await call('POST', '/api/auth/login', { json: { email: 'admin@test.local', password: 'NewAdminPass123', portal: 'field_worker' } });
  check('admin cannot use field_worker portal -> 403', r.status === 403);

  r = await call('POST', '/api/auth/register', { json: { full_name: 'สมชาย ลงพื้นที่', email: 'Worker1@Test.local', password: 'WorkerPass123' } });
  check('worker self-registration -> 201', r.status === 201, JSON.stringify(r.body));
  const worker1Id = r.body?.id;
  r = await call('PUT', '/api/auth/profile', { token: admin, json: { full_name: 'ผู้ดูแล', email: 'worker1@test.local', current_password: 'NewAdminPass123' } });
  check('profile rejects duplicate email -> 409', r.status === 409);
  r = await call('POST', '/api/auth/login', { json: { email: 'worker1@test.local', password: 'WorkerPass123', portal: 'field_worker' } });
  check('pending worker cannot login -> 403', r.status === 403);
  r = await call('PATCH', `/api/users/${worker1Id}/approval`, { token: admin, json: { decision: 'approved' } });
  check('admin approves worker', r.status === 200, JSON.stringify(r.body));
  r = await call('POST', '/api/auth/login', { json: { email: 'worker1@test.local', password: 'WorkerPass123', portal: 'field_worker' } });
  check('approved worker login', r.status === 200 && r.body?.token);
  const worker = r.body?.token;
  r = await call('POST', '/api/auth/register', { json: { full_name: 'x', email: 'bad-email', password: 'short' } });
  check('register with invalid data -> 400', r.status === 400);
  r = await call('GET', '/api/users', { token: worker });
  check('worker cannot list users -> 403', r.status === 403);
  r = await call('GET', '/api/projects');
  check('no token -> 401', r.status === 401);

  // ---- B. project workflow
  r = await call('POST', '/api/projects', { token: admin, json: { project_code: 'P-001', project_name: 'บ้านทดสอบ', customer_name: 'ลูกค้า', site_address: 'กรุงเทพ' } });
  check('admin creates project -> 201', r.status === 201, JSON.stringify(r.body));
  const pid = r.body?.id;
  r = await call('GET', `/api/projects/${pid}`, { token: worker });
  check('unassigned field worker cannot open project -> 404', r.status === 404);
  r = await call('GET', '/api/projects', { token: worker });
  check('unassigned project is hidden from field worker list', r.status === 200 && !r.body?.some(project => String(project.id) === String(pid)));
  r = await call('PUT', `/api/projects/${pid}/survey`, { token: worker, json: { survey_sections: [] } });
  check('unassigned field worker cannot write project survey -> 404', r.status === 404);
  r = await call('POST', `/api/projects/${pid}/submit`, { token: worker, json: {} });
  check('unassigned field worker cannot submit project -> 404', r.status === 404);
  r = await call('PUT', `/api/projects/${pid}/assignment`, { token: admin, json: { assigned_worker_id: worker1Id } });
  check('admin assigns project to field worker', r.status === 200, JSON.stringify(r.body));
  r = await call('GET', `/api/projects/${pid}/lifecycle`, { token: admin });
  check('new lifecycle starts at customer conversation', r.status === 200 && r.body?.lifecycle?.stage === 'lead', JSON.stringify(r.body));
  const lifecycle = {
    stage: 'installation_scheduled',
    customer_contact_name: 'ผู้ติดต่อทดสอบ',
    customer_phone: '0800000000',
    customer_email: 'customer@test.local',
    utility_account_number: '123456789012',
    monthly_consumption_kwh: 650,
    survey_summary: 'หลังคาพร้อมติดตั้ง',
    equipment: [{ name: 'แผงทดสอบ', quantity: 10, unit: 'แผง', unit_price: 4000 }],
    quote_total: 100000,
    quote_valid_until: '2026-12-31',
    quote_accepted_at: '2026-11-01',
    deposit_paid: true,
    deposit_paid_at: '2026-11-02',
    installation_scheduled_date: '2026-11-10',
    installation_completed_date: '2026-11-11',
    handover_date: '2026-11-12',
    balance_paid: true,
    balance_paid_at: '2026-11-12',
    utility_permit_status: 'approved',
    utility_permit_submitted_at: '2026-11-13',
    utility_permit_approved_at: '2026-11-14',
    warranty_start_date: '2026-11-11',
    monthly_report: {
      period_start: '2026-12-11', period_end: '2027-01-10',
      energy_generated_kwh: 500, bill_before: 3000, bill_after: 1800, saving_amount: 1200
    },
    annual_reports: [{
      year: 1, period_start: '2026-11-11', period_end: '2027-11-10',
      energy_generated_kwh: 6000, bill_before: 36000, bill_after: 21000, saving_amount: 15000
    }],
    cleanings: [
      { year: 1, scheduled_date: '2027-11-11', completed: false, completed_date: '' },
      { year: 2, scheduled_date: '2028-11-11', completed: false, completed_date: '' },
      { year: 3, scheduled_date: '2029-11-11', completed: false, completed_date: '' }
    ]
  };
  r = await call('PUT', `/api/projects/${pid}/lifecycle`, { token: admin, json: lifecycle });
  check('admin saves customer, BOQ, payments, and warranty plan', r.status === 200, JSON.stringify(r.body));
  r = await call('GET', `/api/projects/${pid}/lifecycle`, { token: worker });
  check('field worker cannot read lifecycle financial records -> 403', r.status === 403);
  r = await call('PUT', `/api/projects/${pid}/lifecycle`, { token: worker, json: lifecycle });
  check('field worker cannot change lifecycle records -> 403', r.status === 403);
  r = await call('PUT', `/api/projects/${pid}/lifecycle`, { token: admin, json: { ...lifecycle, customer_email: 'invalid' } });
  check('invalid lifecycle email -> 400', r.status === 400);
  r = await call('GET', '/api/projects', { token: admin });
  const trackedProject = r.body?.find(project => String(project.id) === String(pid));
  check('project list includes business lifecycle stage and contact', trackedProject?.lifecycle_stage === lifecycle.stage && trackedProject?.lifecycle_phone === lifecycle.customer_phone);
  check('lifecycle project list includes BOQ item count', Number(trackedProject?.lifecycle_equipment_count) === 1);
  r = await call('GET', '/api/projects', { token: worker });
  const workerProject = r.body?.find(project => String(project.id) === String(pid));
  check('project list hides customer phone from field workers', workerProject?.lifecycle_stage === lifecycle.stage && workerProject?.lifecycle_phone == null);
  const projectTracking = {
    checks: {
      preliminary_info: true, customer_contacted: true, survey: true, survey_documents: true,
      quotation: true, waiting_close: false, deal: false, deposit_invoice: false, first_payment: false,
      installation: false, commissioning: false, handover: false, final_payment: false
    },
    installation_date: '2026-12-01',
    installation_time: '09:30',
    commissioning_date: '2026-12-02',
    commissioning_time: '15:45',
    note: 'ลูกค้าขอให้โทรยืนยันก่อนเข้าติดตั้ง'
  };
  r = await call('GET', '/api/project-tracking', { token: worker });
  check('tracking checklist is available to field workers', r.status === 200 && r.body?.some(project => String(project.id) === String(pid)));
  r = await call('PUT', `/api/projects/${pid}/tracking`, { token: worker, json: projectTracking });
  check('field worker saves tracking checklist, appointment times, and note', r.status === 200 && r.body?.tracking?.installation_time === '09:30' && r.body?.tracking?.commissioning_time === '15:45' && r.body?.tracking?.note === projectTracking.note, JSON.stringify(r.body));
  r = await call('GET', '/api/project-tracking', { token: admin });
  const savedTracking = r.body?.find(project => String(project.id) === String(pid))?.tracking;
  check('tracking checklist, appointment times, and note persist', savedTracking?.checks?.preliminary_info === true && savedTracking?.installation_date === '2026-12-01' && savedTracking?.commissioning_time === '15:45' && savedTracking?.note === projectTracking.note);
  r = await call('PUT', `/api/projects/${pid}/tracking`, { token: worker, json: { ...projectTracking, installation_time: '25:99' } });
  check('invalid tracking time -> 400', r.status === 400);
  r = await call('PUT', `/api/projects/${pid}/tracking`, { token: worker, json: { ...projectTracking, note: 'x'.repeat(2001) } });
  check('over-long tracking note -> 400', r.status === 400);
  r = await call('GET', '/api/service-calendar', { token: admin });
  check('service calendar includes tracked installation and commissioning appointments', r.status === 200 && r.body?.events?.length === 10 && r.body.events.some(event => event.type === 'installation' && event.date === projectTracking.installation_date && event.time === projectTracking.installation_time) && r.body.events.some(event => event.type === 'commissioning' && event.date === projectTracking.commissioning_date && event.time === projectTracking.commissioning_time), JSON.stringify(r.body));
  r = await call('POST', '/api/calendar-events', { json: { title: 'ไม่มีสิทธิ์', date: '2026-12-03' } });
  check('manual calendar event requires sign-in -> 401', r.status === 401);
  r = await call('POST', '/api/calendar-events', { token: admin, json: { title: 'นัดหมายทั่วไป', date: '2026-12-03', time: '10:15', note: 'เพิ่มจากหน้าปฏิทินโดยตรง' } });
  const manualCalendarEvent = r.body?.event;
  check('admin adds standalone calendar event without tracking project', r.status === 201 && manualCalendarEvent?.source === 'manual' && manualCalendarEvent?.project_id == null && manualCalendarEvent?.time === '10:15', JSON.stringify(r.body));
  r = await call('GET', '/api/service-calendar', { token: admin });
  check('standalone calendar event appears in service calendar', r.status === 200 && r.body?.events?.some(event => String(event.id) === String(manualCalendarEvent?.id) && event.title === 'นัดหมายทั่วไป'));
  r = await call('POST', '/api/calendar-events', { token: admin, json: { title: 'วันที่ไม่ถูกต้อง', date: '2026-02-30' } });
  check('manual calendar event rejects invalid date -> 400', r.status === 400);
  r = await call('POST', '/api/calendar-events', { token: worker, json: { title: 'พนักงานเพิ่มนัด', date: '2026-12-03' } });
  check('field worker cannot add manual calendar events -> 403', r.status === 403);
  r = await call('DELETE', `/api/calendar-events/${manualCalendarEvent?.id}`, { token: admin });
  check('admin deletes standalone calendar event', r.status === 200);
  r = await call('GET', '/api/service-calendar', { token: worker });
  check('field worker cannot read service calendar -> 403', r.status === 403);
  for (const kind of ['quotation', 'deposit', 'handover', 'balance', 'permit', 'monthly-savings', 'annual-savings', 'cleaning-schedule']) {
    r = await call('GET', `/api/projects/${pid}/lifecycle/documents/${kind}.pdf`, { token: admin });
    check(`${kind} lifecycle PDF is generated`, isPdf(r), `status ${r.status}: ${r.body?.error || r.buf.length + ' bytes'}`);
  }
  r = await call('GET', `/api/projects/${pid}/lifecycle/documents/quotation.pdf`, { token: worker });
  check('field worker cannot download financial documents -> 403', r.status === 403);
  r = await call('POST', '/api/projects', { token: admin, json: { project_code: 'P-001', project_name: 'dup' } });
  check('duplicate project code -> 409', r.status === 409, String(r.status));
  r = await call('POST', '/api/projects', { token: admin, json: { project_code: 'X'.repeat(100), project_name: 'too long code' } });
  check('over-long project code -> 400 (not 500)', r.status === 400, String(r.status));
  r = await call('POST', '/api/projects', { token: admin, json: { project_code: 'P-002', project_name: 'bad map', site_map_url: 'https://evil.example.com/x' } });
  check('non-Google map URL rejected -> 400', r.status === 400);
  r = await call('POST', '/api/projects', { token: worker, json: { project_code: 'P-W', project_name: 'x' } });
  check('worker cannot create project -> 403', r.status === 403);

  r = await call('GET', `/api/projects/${pid}`, { token: worker });
  const items = r.body?.items || [];
  check('worker loads project with inspection items', r.status === 200 && items.length > 0, String(items.length));
  r = await call('GET', '/api/projects/999999', { token: worker });
  check('missing project -> 404', r.status === 404);
  r = await call('POST', `/api/projects/${pid}/submit`, { token: worker, json: {} });
  check('submit with pending items -> 409', r.status === 409);
  r = await call('PUT', `/api/inspections/${items[0].inspection_id}`, { token: worker, json: { result: 'pass', note: 'x'.repeat(70000) } });
  check('over-long inspection note -> 400 (not 500/accepted)', r.status === 400, String(r.status));
  r = await call('PUT', `/api/inspections/${items[0].inspection_id}`, { token: worker, json: { result: 'bogus' } });
  check('invalid inspection result -> 400', r.status === 400);
  let allOk = true;
  for (const it of items) {
    const rr = await call('PUT', `/api/inspections/${it.inspection_id}`, { token: worker, json: { result: it.item_code === 'MNT-005' ? 'na' : 'pass', note: 'ตรวจแล้ว' } });
    if (rr.status !== 200) allOk = false;
  }
  check('worker records all inspection results', allOk);
  r = await call('POST', `/api/projects/${pid}/submit`, { token: worker, json: {} });
  check('worker submits project', r.status === 200, JSON.stringify(r.body));
  r = await call('POST', `/api/projects/${pid}/review`, { token: admin, json: { decision: 'approved' } });
  check('admin approves project', r.status === 200);
  r = await call('GET', '/api/projects', { token: admin });
  check('completed project is removed from active project list', r.status === 200 && !r.body?.some(project => String(project.id) === String(pid)));
  r = await call('GET', '/api/projects?status=completed', { token: admin });
  check('completed project appears in completed projects list', r.status === 200 && r.body?.some(project => String(project.id) === String(pid) && project.status === 'completed'));
  r = await call('GET', '/api/projects?status=invalid', { token: admin });
  check('project list rejects unsupported status filter -> 400', r.status === 400);
  r = await call('GET', '/api/project-tracking', { token: admin });
  check('completed project is removed from active tracking checklist', r.status === 200 && !r.body?.some(project => String(project.id) === String(pid)));
  r = await call('PUT', `/api/inspections/${items[0].inspection_id}`, { token: worker, json: { result: 'fail' } });
  check('approved project locks inspection edits -> 409', r.status === 409);
  r = await call('POST', `/api/projects/${pid}/submit`, { token: worker, json: {} });
  check('worker cannot re-submit an APPROVED project -> 409', r.status === 409, `got ${r.status}`);
  r = await call('GET', `/api/projects/${pid}`, { token: admin });
  check('approved project stays approved', r.body?.project?.workflow_status === 'approved', r.body?.project?.workflow_status);
  r = await call('GET', `/api/projects/${pid}/boq`, { token: worker });
  check('new project BOQ separates installer and contractor items', r.status === 200 && r.body?.items?.length === 53 && r.body.items.every(item => item.quantity === '' && item.note === '') && r.body.items.some(item => item.category === 'อุปกรณ์เดินระบบไฟฟ้า' && item.item === 'สายไฟฟ้า DC สีแดง เบอร์ 6 Sq.mm.' && item.assigned_to === 'installer') && r.body.items.some(item => item.category === 'ก่อสร้าง' && item.item === 'บ่อปูน ขนาด 40x40' && item.assigned_to === 'contractor'), JSON.stringify(r.body?.items?.length));
  const defaultBoqItems = r.body?.items || [];
  r = await call('GET', `/api/projects/${pid}/exports/boq.pdf`, { token: worker });
  check('BOQ PDF is generated from the default template', isPdf(r), `status ${r.status}`);
  r = await call('PUT', `/api/projects/${pid}/boq`, { token: worker, json: { items: defaultBoqItems } });
  check('approved project locks BOQ edits -> 409', r.status === 409, `got ${r.status}`);
  r = await call('POST', `/api/projects/${pid}/review`, { token: admin, json: { decision: 'changes_requested', note: 'แก้ไข' } });
  check('admin sends back for changes', r.status === 200);
  r = await call('PUT', `/api/inspections/${items[0].inspection_id}`, { token: worker, json: { result: 'pass' } });
  check('worker can edit again after changes requested', r.status === 200);

  // ---- C. cut sheet, survey, PDFs
  r = await call('GET', `/api/projects/${pid}/exports/cut-sheet.pdf`, { token: worker });
  check('EMPTY cut-sheet PDF is a valid PDF', isPdf(r), `status ${r.status} len ${r.buf.length}`);
  r = await call('PUT', `/api/projects/${pid}/equipment-cut-sheet`, { token: worker, json: { items: [{ id: 'mc4', size: '', quantity: '10' }, { id: 'rail_4_8m', size: '', quantity: '6' }, { id: 'custom_123e4567-e89b-12d3-a456-426614174000', custom: true, side: 'left', label: 'สายพิเศษ', size: '4 sqmm', quantity: '2.5' }] } });
  check('save cut sheet', r.status === 200, JSON.stringify(r.body));
  r = await call('PUT', `/api/projects/${pid}/equipment-cut-sheet`, { token: worker, json: { items: [{ id: 'nope', size: '', quantity: '1' }] } });
  check('cut sheet rejects unknown item id -> 400', r.status === 400);
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet`, { token: worker });
  check('read cut sheet back', r.status === 200 && r.body?.items?.length === 3, JSON.stringify(r.body));
  r = await call('PUT', `/api/projects/${pid}/equipment-cut-sheet/contractor`, { token: worker, json: { items: [{ id: 'mc4', size: '', quantity: '2' }] } });
  check('save contractor cut sheet separately', r.status === 200, JSON.stringify(r.body));
  r = await call('PUT', `/api/projects/${pid}/equipment-cut-sheet/installer`, { token: worker, json: { items: [{ id: 'mc4', size: '', quantity: '5' }] } });
  check('save installer cut sheet separately', r.status === 200, JSON.stringify(r.body));
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet/contractor`, { token: worker });
  check('contractor cut sheet retains its own data', r.status === 200 && r.body?.items?.length === 1 && r.body.items[0]?.quantity === '2');
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet/installer`, { token: worker });
  check('installer cut sheet retains its own data', r.status === 200 && r.body?.items?.length === 1 && r.body.items[0]?.quantity === '5');
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet`, { token: worker });
  check('separate cut sheets leave regular cut sheet unchanged', r.status === 200 && r.body?.items?.length === 3 && r.body.items.some(item => item.id === 'mc4' && item.quantity === '10'));
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet/unknown`, { token: worker });
  check('cut sheet rejects unknown assignee -> 400', r.status === 400);
  r = await call('GET', `/api/projects/${pid}/boq`, { token: worker });
  const boqItems = (r.body?.items || []).map((item, index) => ({ ...item, ...(index === 0 ? { quantity: '405' } : {}) }));
  check('BOQ template contains all default items', r.status === 200 && boqItems.length === 53);
  boqItems.push({ id: 'custom_123e4567-e89b-12d3-a456-426614174000', assigned_to: 'contractor', category: 'อุปกรณ์เพิ่มเติม', item: 'สายทดสอบ', quantity: '2', unit: 'ม้วน', note: 'รายการเพิ่ม' });
  r = await call('PUT', `/api/projects/${pid}/boq`, { token: worker, json: { items: boqItems } });
  check('save edited BOQ and custom item', r.status === 200, JSON.stringify(r.body));
  r = await call('GET', `/api/projects/${pid}/boq`, { token: worker });
  check('read saved BOQ values and section assignments back', r.status === 200 && r.body?.items?.length === 54 && r.body.items[0]?.quantity === '405' && r.body.items[53]?.item === 'สายทดสอบ' && r.body.items[53]?.assigned_to === 'contractor', JSON.stringify(r.body?.items?.length));
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet`, { token: worker });
  check('saving BOQ leaves cut-sheet data unchanged', r.status === 200 && r.body?.items?.length === 3 && r.body.items.some(item => item.id === 'mc4' && item.quantity === '10'));
  r = await call('GET', `/api/projects/${pid}/exports/boq.pdf`, { token: worker });
  check('BOQ PDF is generated after saving custom items', isPdf(r), `status ${r.status}`);
  r = await call('PUT', `/api/projects/${pid}/boq`, { token: worker, json: { items: [{ id: 'not-a-template-item', category: 'อื่นๆ', item: 'invalid', quantity: '1', unit: 'ชิ้น', note: '' }] } });
  check('BOQ rejects unknown item ids -> 400', r.status === 400);
  r = await call('GET', `/api/projects/${pid}/exports/cut-sheet.pdf`, { token: worker });
  check('cut-sheet PDF with data', isPdf(r), `status ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/exports/cut-sheet-contractor.pdf`, { token: worker });
  check('contractor cut-sheet PDF uses separate data', isPdf(r), `status ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/exports/cut-sheet-installer.pdf`, { token: worker });
  check('installer cut-sheet PDF uses separate data', isPdf(r), `status ${r.status}`);
  const itemId = '123e4567-e89b-12d3-a456-426614174111';
  r = await call('PUT', `/api/projects/${pid}/survey`, { token: worker, json: { survey_sections: [{ title: '1 สำรวจหลังคา', items: [{ id: itemId, label: 'ประเภทหลังคา', side: 'left', checked: false, value: 'เมทัลชีท' }] }] } });
  check('save site survey', r.status === 200, JSON.stringify(r.body));
  r = await call('PUT', `/api/projects/${pid}/survey`, { token: worker, json: { survey_sections: 'nope' } });
  check('survey rejects bad sections -> 400', r.status === 400);
  r = await call('GET', `/api/projects/${pid}/exports/site-survey.pdf`, { token: worker });
  check('site-survey PDF', isPdf(r), `status ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/exports/installation.pdf`, { token: worker });
  check('installation PDF', isPdf(r), `status ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/exports/bogus.pdf`, { token: worker });
  check('unknown PDF kind -> 404', r.status === 404);

  // equipment + quotation
  r = await call('POST', '/api/equipment', { token: admin, json: { equipment_name: 'แผง 550W', unit_name: 'แผง', unit_price: 5200.5 } });
  check('admin adds equipment', r.status === 201, JSON.stringify(r.body));
  const eqId = r.body?.id;
  r = await call('POST', `/api/projects/${pid}/equipment`, { token: admin, json: { equipment_id: eqId, quantity: 12 } });
  check('add equipment to project', r.status === 201, JSON.stringify(r.body));
  r = await call('POST', `/api/projects/${pid}/equipment`, { token: admin, json: { equipment_id: eqId, quantity: 3 } });
  check('adding the same equipment twice is handled (409, not 500)', r.status === 409, `got ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/report.pdf`, { token: admin });
  check('quotation PDF (admin)', isPdf(r), `status ${r.status}`);
  r = await call('GET', `/api/projects/${pid}/report.pdf`, { token: worker });
  check('quotation PDF forbidden for worker -> 403', r.status === 403);

  // ---- E. photos
  const mkForm = (buf, filename, type) => { const f = new FormData(); f.append('photos', new Blob([buf], { type }), filename); return f; };
  r = await call('POST', `/api/inspections/${items[0].inspection_id}/photos`, { token: worker, form: mkForm(PNG, 'ภาพหน้างาน.png', 'image/png') });
  check('upload valid PNG evidence photo', r.status === 201, JSON.stringify(r.body));
  const photoId = r.body?.photos?.[0]?.id;
  r = await call('GET', `/api/photos/${photoId}/content`, { token: worker });
  check('download evidence photo', r.status === 200 && r.type.startsWith('image/png') && r.buf.equals(PNG), `${r.status} ${r.type}`);
  r = await call('GET', `/api/projects/${pid}`, { token: worker });
  const names = (r.body?.items || []).flatMap(i => i.photos.map(p => p.original_name));
  check('Thai filename preserved', names.includes('ภาพหน้างาน.png'), JSON.stringify(names));
  r = await call('POST', `/api/inspections/${items[0].inspection_id}/photos`, { token: worker, form: mkForm(Buffer.from('<html><script>alert(1)</script></html>'), 'evil.html', 'image/png') });
  check('disguised HTML upload (fake image/png) rejected -> 400', r.status === 400, `got ${r.status}`);
  r = await call('POST', `/api/inspections/${items[0].inspection_id}/photos`, { token: worker, form: mkForm(PNG, 'a.gif', 'image/gif') });
  check('unsupported mime rejected -> 400', r.status === 400);
  r = await call('POST', `/api/projects/${pid}/survey/photos/pv_layout`, { token: worker, form: (() => { const f = mkForm(PNG, 'ภาพแผงหลังคา.png', 'image/png'); f.append('deleted_photo_ids', '[]'); return f; })() });
  check('upload survey photo (PV layout)', r.status === 200, JSON.stringify(r.body));
  r = await call('GET', `/api/projects/${pid}/survey`, { token: worker });
  const sp = r.body?.survey?.photos?.[0];
  check('survey photo listed', !!sp, JSON.stringify(r.body?.survey?.photos));
  if (sp) { const rr = await call('GET', `/api/site-survey-photos/${sp.id}/content`, { token: worker }); check('download survey photo', rr.status === 200 && rr.buf.equals(PNG)); }
  r = await call('GET', `/api/projects/${pid}/exports/site-survey.pdf`, { token: worker });
  check('site-survey PDF with Thai-captioned photo', isPdf(r) && /\/Subtype\s*\/Image\b/.test(r.buf.toString('latin1')), `status ${r.status}`);

  // ---- F. robustness / security
  r = await call('POST', '/api/categories', { token: admin, raw: '{"category_name": ' });
  check('malformed JSON body -> 400', r.status === 400, `got ${r.status}`);
  r = await call('GET', '/api/does-not-exist', { token: admin });
  check('unknown /api route -> JSON 404', r.status === 404 && r.type.includes('json'), `${r.status} ${r.type}`);
  r = await call('POST', '/api/users', { token: admin, json: { full_name: 'Bad Email', email: 'not-an-email', password: 'LongEnough123', role: 'field_worker' } });
  check('admin create user with invalid email -> 400', r.status === 400, `got ${r.status}`);
  r = await call('POST', '/api/items', { token: admin, json: { category_id: 99999, item_name: 'orphan' } });
  check('item with unknown category -> 400 (not 500)', r.status === 400, `got ${r.status}`);
  r = await call('POST', '/api/users', { token: admin, json: { full_name: 'Temp Worker', email: 'temp@test.local', password: 'TempWorker123', role: 'field_worker' } });
  check('admin creates user', r.status === 201, JSON.stringify(r.body));
  const tempId = r.body?.id;
  r = await call('POST', '/api/auth/login', { json: { email: 'temp@test.local', password: 'TempWorker123', portal: 'field_worker' } });
  const tempToken = r.body?.token;
  r = await call('GET', '/api/projects', { token: tempToken });
  check('temp worker token works before deletion', r.status === 200);
  check('unassigned temp worker cannot see another worker project', !r.body?.some(project => String(project.id) === String(pid)));
  r = await call('GET', `/api/projects/${pid}`, { token: tempToken });
  check('field worker cannot read another worker project -> 404', r.status === 404);
  r = await call('GET', `/api/projects/${pid}/equipment-cut-sheet/installer`, { token: tempToken });
  check('field worker cannot read another worker cut sheet -> 404', r.status === 404);
  r = await call('PUT', `/api/projects/${pid}/survey`, { token: tempToken, json: { survey_sections: [] } });
  check('field worker cannot modify another worker survey -> 404', r.status === 404);
  r = await call('PUT', `/api/inspections/${items[0].inspection_id}`, { token: tempToken, json: { result: 'pass' } });
  check('field worker cannot modify another worker inspection -> 404', r.status === 404);
  r = await call('POST', `/api/projects/${pid}/submit`, { token: tempToken, json: {} });
  check('field worker cannot submit another worker project -> 404', r.status === 404);
  r = await call('GET', '/api/project-tracking', { token: tempToken });
  check('project tracking excludes projects not assigned to field worker', r.status === 200 && !r.body?.some(project => String(project.id) === String(pid)));
  r = await call('GET', '/api/dashboard', { token: tempToken });
  check('dashboard counts only assigned projects', r.status === 200 && Number(r.body?.projects?.total) === 0 && Number(r.body?.inspections?.total) === 0);
  r = await call('PATCH', `/api/users/${tempId}/approval`, { token: admin, json: { decision: 'approved' } });
  await db.execute('UPDATE users SET is_active=FALSE WHERE id=?', [tempId]);
  r = await call('GET', '/api/projects', { token: tempToken });
  check('deactivated user token is rejected -> 401', r.status === 401, `got ${r.status}`);
  await db.execute('UPDATE users SET is_active=TRUE WHERE id=?', [tempId]);
  r = await call('DELETE', `/api/users/${tempId}`, { token: admin });
  check('admin deletes user', r.status === 200);
  r = await call('GET', '/api/projects', { token: tempToken });
  check('deleted user token is rejected -> 401', r.status === 401, `got ${r.status}`);
  r = await call('DELETE', '/api/users/1', { token: admin });
  check('cannot delete the last/own admin', r.status === 400 || r.status === 409);

  // photo cleanup on project delete
  if (UPLOAD_DIR) {
    const [rows] = await db.query('SELECT file_name FROM inspection_photos WHERE drive_file_id IS NULL');
    const [rows2] = await db.query('SELECT file_name FROM project_site_survey_photos');
    const files = [...rows, ...rows2].map(x => x.file_name);
    check('uploaded files exist on disk before project deletion', files.length >= 2 && files.every(f => fs.existsSync(path.join(UPLOAD_DIR, f))), JSON.stringify(files));
    r = await call('DELETE', `/api/projects/${pid}`, { token: admin });
    check('admin deletes project', r.status === 200);
    await new Promise(res => setTimeout(res, 400));
    check('ALL photo files removed from disk after project deletion', files.every(f => !fs.existsSync(path.join(UPLOAD_DIR, f))), JSON.stringify(files.filter(f => fs.existsSync(path.join(UPLOAD_DIR, f)))));
  }

  // brute force protection (last: locks this email)
  let got429 = false;
  for (let i = 0; i < 25; i++) {
    const rr = await call('POST', '/api/auth/login', { json: { email: 'admin@test.local', password: 'wrong-' + i, portal: 'reviewer' } });
    if (rr.status === 429) { got429 = true; break; }
  }
  check('login brute force is rate limited (429)', got429);
  r = await call('GET', '/api/dashboard', { token: admin });
  check('existing admin session unaffected by login throttling', r.status === 200);

  await db.end();
  const failed = results.filter(x => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log('FAILED:\n - ' + failed.map(x => x.name).join('\n - ')); }
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
