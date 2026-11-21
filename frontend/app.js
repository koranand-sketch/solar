const $ = s => document.querySelector(s);
let token = localStorage.getItem('solar_token') || '';
let currentUser = null, currentPage = 'dashboard', currentProject = null, currentProjectReturnPage='projects', currentWorkflow = '', currentCanEditProject=false, currentWorkStage='survey', currentBoqSection='installer', currentCutSheetAssignee='', presenceTimer = null, sideAvatarUrl = null, profilePreviewUrl = null;
const equipmentCutSheetColumns=[
 [
  {id:'box',label:'BOX'},
  {id:'pull_box',label:'Pull Box (กล่องเหล็ก)'},
  {id:'kbjq_panel',label:'ตู้ไฟ KBJQ'},
  {id:'kbss_switchboard',label:'ตู้สวิทซ์บอร์ด KBSS'},
  {id:'circuit_breaker_kA',label:'เซอร์กิต (ระบุ P / A / kA)'},
  {id:'circuit_breaker_kA_2',label:'เซอร์กิต (ระบุ P / A / kA)'},
  {id:'breaker_A_1',label:'เบรกเกอร์ (ระบุ P / A)'},
  {id:'breaker_A_2',label:'เบรกเกอร์ (ระบุ P / A)'},
  {id:'cv_cable_1',label:'สาย CV (ระบุ Sqmm.)'},
  {id:'cv_cable_2',label:'สาย CV (ระบุ Sqmm.)'},
  {id:'red_dc_cable',label:'สาย DC สีแดง (m.)'},
  {id:'ac_cable',label:'สาย AC'},
  {id:'lan_cable',label:'สายแลน'},
  {id:'mc4',label:'MC4'},
  {id:'wireway',label:'รางไวเวย์'},
  {id:'shallow_channel',label:'รางซีตื้น'},
  {id:'plastic_trunking',label:'รางพลาสติก'},
  {id:'white_conduit',label:'ท่อขาว'},
  {id:'white_corrugated_conduit',label:'ท่อลูกฟูกขาว'},
  {id:'crab_clamp',label:'แคล้มก้ามปู'},
  {id:'connector',label:'คอนเนคเตอร์'},
  {id:'straight_coupler',label:'ข้อต่อตรง'},
  {id:'threaded_coupler',label:'ข้อต่อเกลียว'},
  {id:'flex_conduit',label:'ท่อเฟล็ก'},
  {id:'flex_conduit_connector',label:'คอนเนคเตอร์ท่อเฟล็ก'},
  {id:'conduit_clamp',label:'แคล้มประกับ'},
  {id:'emt_conduit',label:'ท่อ EMT'},
  {id:'imc_conduit',label:'ท่อ IMC'}
 ],
 [
  {id:'rail_4_8m',label:'Rail 4.8 m.'},
  {id:'mid_clamp',label:'Mid Clamp (มิดแคล้มป์)'},
  {id:'end_clamp',label:'End Clamp (เอ็นแคล้มป์)'},
  {id:'rail_splice',label:'Rail Splice (ต่อราง)'},
  {id:'grounding_lug',label:'Grounding Lug (ล็อคกราวน์)'},
  {id:'grounding_clip',label:'Grounding Clip (แผ่นกราวน์)'},
  {id:'pantile',label:'Pantile (แพนไทน์)'},
  {id:'hanger_bolt',label:'Hanger Bolt (แฮงเกอร์โบลท์)'},
  {id:'l_feet',label:'L-Feet (แอล)'},
  {id:'seam_clamp',label:'Seam Clamp (แคล้มป์หนีบลอน)'},
  {id:'cable_clip',label:'Cable Clip (คลิปล็อกสายไฟ)'}
 ]
];
const statusText = {pass:'ผ่าน',fail:'ไม่ผ่าน',pending:'ยังไม่ตรวจ',na:'ไม่เกี่ยวข้อง'};
const statusClass = {pass:'pass',fail:'fail',pending:'pending',na:'na'};
async function api(url, options={}) {
  const headers = {...(options.headers||{})};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type']='application/json';
  const res = await fetch('/api'+url,{...options,headers});
  const type = res.headers.get('content-type')||'';
  if (!res.ok) { const data=type.includes('application/json')?await res.json():{error:'เกิดข้อผิดพลาด'}; if(res.status===401 && token){logout(false)} throw new Error(data.error||'เกิดข้อผิดพลาด'); }
  return type.includes('application/json') ? res.json() : res;
}
function startPresence(){if(presenceTimer)clearInterval(presenceTimer);const ping=()=>{if(token&&document.visibilityState==='visible')api('/auth/presence',{method:'POST'}).catch(()=>{})};ping();presenceTimer=setInterval(ping,30000)}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')startPresence()});
let noticeTimer=null;
function showNotice(message,bad=false,scrollToTop=true){const n=$('#notice');n.textContent=message;n.classList.remove('hidden','bad');if(bad)n.classList.add('bad');if(scrollToTop)window.scrollTo({top:0,behavior:'smooth'});clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.classList.add('hidden'),4500)}
function esc(v=''){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
const projectStagePages={
 'survey-projects':{stage:'survey',title:'สำรวจหน้างาน',action:'เปิดงานสำรวจ'},
 'boq-projects':{stage:'boq',title:'BOQ',action:'เปิด BOQ'},
 'boq-installer-projects':{stage:'boq',title:'BOQ · ผู้ติดตั้ง',action:'เปิด BOQ',boqSection:'installer'},
 'boq-contractor-projects':{stage:'boq',title:'BOQ · ผู้รับเหมา',action:'เปิด BOQ',boqSection:'contractor'},
 'installation-projects':{stage:'installation',title:'ตรวจสอบอุปกรณ์',action:'เปิดงานตรวจสอบ'},
 'cut-sheet-projects':{stage:'cut-sheet',title:'ใบตัดสต็อกอุปกรณ์',action:'เปิดใบตัดสต็อก'}
};
function setPage(page){currentPage=page;document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page===page));$('#pageTitle').textContent=({dashboard:'ภาพรวม',projects:'โครงการตรวจสอบ','completed-projects':'งานเสร็จสิ้น',tracking:'ติดตามสถานะ','service-calendar':'ปฏิทินบริการ',checklist:'จัดการรายการตรวจ',users:'ผู้ใช้งาน',profile:'โปรไฟล์ของฉัน',...Object.fromEntries(Object.entries(projectStagePages).map(([key,value])=>[key,value.title]))})[page]||'ตรวจสอบโครงการ';closeMobileMenu();renderPage().catch(e=>showNotice(e.message,true))}
function logout(reload=true){token='';currentUser=null;currentProject=null;if(sideAvatarUrl){URL.revokeObjectURL(sideAvatarUrl);sideAvatarUrl=null}if(profilePreviewUrl){URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null}if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null}$('#pageContent').innerHTML='';closeModal();localStorage.removeItem('solar_token');$('#appView').classList.add('hidden');$('#loginView').classList.remove('hidden');if(reload)$('#password').value=''}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault();$('#loginError').textContent='';try{const d=await api('/auth/login',{method:'POST',body:JSON.stringify({email:$('#email').value,password:$('#password').value,portal:$('#loginRole').value})});token=d.token;currentUser=d.user;localStorage.setItem('solar_token',token);initApp()}catch(err){$('#loginError').textContent=err.message}});
document.querySelectorAll('[data-login-role]').forEach(button=>button.addEventListener('click',()=>{
 const selected=button.dataset.loginRole;
 $('#loginRole').value=selected;
 document.querySelectorAll('[data-login-role]').forEach(option=>{
  const active=option.dataset.loginRole===selected;
  option.classList.toggle('is-selected',active);
  option.setAttribute('aria-pressed',String(active));
 });
}));
$('#registerBtn').addEventListener('click',()=>{
 modal(`<div class="modal-head"><h3>สมัครพนักงานลงพื้นที่</h3><button class="close-btn" id="closeModal">✕</button></div><p class="small muted">สร้างบัญชีเพื่อส่งคำขอเข้าใช้งาน ผู้ดูแลระบบจะตรวจสอบและอนุมัติก่อน</p><form id="registerForm" autocomplete="off"><div class="field-grid"><label class="wide">ชื่อ-นามสกุล *<input name="full_name" required maxlength="150" autocomplete="name"></label><label class="wide">อีเมล *<input name="email" type="email" required maxlength="190" autocomplete="email"></label><label class="wide">รหัสผ่าน (อย่างน้อย 10 ตัวอักษร) *<input name="password" type="password" required minlength="10" autocomplete="new-password"></label><label class="wide">ยืนยันรหัสผ่าน *<input name="password_confirm" type="password" required minlength="10" autocomplete="new-password"></label></div><p id="registerError" class="error" role="alert"></p><div class="form-actions"><button class="btn primary">ส่งคำขอสมัคร</button></div></form>`);
 $('#closeModal').onclick=closeModal;
 $('#registerForm').onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));$('#registerError').textContent='';if(data.password!==data.password_confirm){$('#registerError').textContent='รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน';return}try{const result=await api('/auth/register',{method:'POST',body:JSON.stringify({full_name:data.full_name,email:data.email,password:data.password})});closeModal();$('#email').value=data.email;$('#password').value='';$('#loginError').textContent=result.message}catch(err){$('#registerError').textContent=err.message}};
});
$('#logoutBtn').addEventListener('click',()=>logout());
$('#profileButton').addEventListener('click',()=>setPage('profile'));
function closeMobileMenu(){const sidebar=$('#sidebar'),button=$('#menuBtn'),backdrop=$('#sidebarBackdrop');sidebar.classList.remove('open');button.setAttribute('aria-expanded','false');backdrop.hidden=true}
function toggleMobileMenu(){const sidebar=$('#sidebar'),button=$('#menuBtn'),backdrop=$('#sidebarBackdrop'),open=!sidebar.classList.contains('open');sidebar.classList.toggle('open',open);button.setAttribute('aria-expanded',String(open));backdrop.hidden=!open}
$('#menuBtn').addEventListener('click',toggleMobileMenu);
$('#sidebarBackdrop').addEventListener('click',closeMobileMenu);
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMobileMenu()});
window.addEventListener('resize',()=>{if(window.innerWidth>960)closeMobileMenu()});
document.querySelectorAll('.nav-link').forEach(b=>b.addEventListener('click',()=>{
 const boqSection=b.dataset.boqSectionLink;
 if(boqSection&&currentProject&&currentWorkStage==='boq'&&$('#boqStage')&&!$('#boqStage').hidden){
  currentProjectReturnPage=b.dataset.page;
  currentPage=b.dataset.page;
  currentBoqSection=boqSection;
  document.querySelectorAll('.nav-link').forEach(link=>link.classList.toggle('active',link.dataset.page===currentPage));
  $('#pageTitle').textContent=projectStagePages[currentPage].title;
  $('#boqStage').querySelectorAll('[data-boq-section-page]').forEach(section=>{section.hidden=section.dataset.boqSectionPage!==boqSection});
  closeMobileMenu();
  return;
 }
 setPage(b.dataset.page);
}));
function updateSidebarUser(){
 $('#sideName').textContent=currentUser.name;$('#sideRole').textContent=currentUser.role==='field_worker'?'พนักงานลงพื้นที่':'ผู้ดูแลระบบ';
 const wrap=$('#sideAvatarWrap'),image=$('#sideAvatar');image.hidden=true;wrap.classList.remove('has-image');
 if(sideAvatarUrl){URL.revokeObjectURL(sideAvatarUrl);sideAvatarUrl=null}
 if(currentUser.has_avatar)api(`/auth/profile/avatar?v=${Date.now()}`).then(response=>response.blob()).then(blob=>{sideAvatarUrl=URL.createObjectURL(blob);image.src=sideAvatarUrl;image.hidden=false;wrap.classList.add('has-image')}).catch(error=>showNotice(error.message,true,false));
}
async function initApp(){if(!token)return;try{const d=await api('/auth/me');currentUser=d.user;$('#loginView').classList.add('hidden');$('#appView').classList.remove('hidden');updateSidebarUser();document.querySelectorAll('.admin-only').forEach(x=>x.classList.toggle('hidden',currentUser.role!=='admin'));document.querySelectorAll('.nav-link').forEach(x=>{if(x.dataset.page==='projects')x.querySelector('span').textContent=currentUser.role==='field_worker'?'งานที่ผู้ดูแลโพสต์':'ติดตามและตรวจรับโครงการ'});startPresence();setPage('dashboard')}catch(e){logout(false)}}
async function renderPage(){if(currentPage==='dashboard')return dashboard();if(currentPage==='projects')return projects();if(currentPage==='completed-projects')return completedProjects();if(projectStagePages[currentPage])return stageProjects();if(currentPage==='tracking')return projectTracking();if(currentPage==='service-calendar')return serviceCalendar();if(currentPage==='checklist')return checklist();if(currentPage==='users')return users();if(currentPage==='profile')return profilePage()}
async function profilePage(){
 if(profilePreviewUrl){URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null}
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>โปรไฟล์ของฉัน</h3><p>ดูและแก้ไขข้อมูลส่วนตัว รูปภาพ อีเมล และรหัสผ่าน</p></div></div>
 <div class="panel profile-panel"><form id="profileForm"><div class="profile-avatar-editor"><span class="avatar profile-avatar-preview" id="profileAvatarPreview"><span class="avatar-fallback">SI</span><img id="profileAvatarImage" alt="รูปโปรไฟล์" hidden></span><label class="btn secondary profile-file-label">เปลี่ยนรูปโปรไฟล์<input id="profileAvatarFile" name="avatar" type="file" accept="image/jpeg,image/png,image/webp"></label><small class="muted">รองรับ JPG, PNG หรือ WEBP ขนาดไม่เกิน 8 MB</small></div>
 <div class="field-grid"><label>ชื่อ-นามสกุล<input name="full_name" value="${esc(currentUser.name)}" required maxlength="150" autocomplete="name"></label><label>อีเมล<input name="email" type="email" value="${esc(currentUser.email)}" required maxlength="190" autocomplete="email"></label><label class="wide">รหัสผ่านปัจจุบัน<input name="current_password" type="password" autocomplete="current-password"><small class="muted">จำเป็นเมื่อเปลี่ยนอีเมลหรือรหัสผ่าน</small></label><label>รหัสผ่านใหม่<input name="new_password" type="password" minlength="10" maxlength="128" autocomplete="new-password"><small class="muted">เว้นว่างหากไม่ต้องการเปลี่ยน</small></label><label>ยืนยันรหัสผ่านใหม่<input name="new_password_confirm" type="password" minlength="10" maxlength="128" autocomplete="new-password"></label></div>
 <p id="profileError" class="error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">บันทึกโปรไฟล์</button></div></form></div>`;
 const preview=$('#profileAvatarPreview'),image=$('#profileAvatarImage'),fileInput=$('#profileAvatarFile');
 if(currentUser.has_avatar){try{const response=await api(`/auth/profile/avatar?v=${Date.now()}`);profilePreviewUrl=URL.createObjectURL(await response.blob());image.src=profilePreviewUrl;image.hidden=false;preview.classList.add('has-image')}catch(error){showNotice(error.message,true,false)}}
 fileInput.addEventListener('change',()=>{if(profilePreviewUrl)URL.revokeObjectURL(profilePreviewUrl);profilePreviewUrl=null;const file=fileInput.files[0];preview.classList.remove('has-image');image.hidden=true;if(!file)return;profilePreviewUrl=URL.createObjectURL(file);image.src=profilePreviewUrl;image.hidden=false;preview.classList.add('has-image')});
 $('#profileForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,data=new FormData(form),error=$('#profileError');error.textContent='';if(data.get('new_password')!==data.get('new_password_confirm')){error.textContent='รหัสผ่านใหม่และการยืนยันไม่ตรงกัน';return}data.delete('new_password_confirm');try{const result=await api('/auth/profile',{method:'PUT',body:data});currentUser=result.user;updateSidebarUser();showNotice('บันทึกโปรไฟล์เรียบร้อยแล้ว');await profilePage()}catch(err){error.textContent=err.message}};
}
async function dashboard(){
 const [d,calendarResponse]=await Promise.all([
  api('/dashboard'),
  currentUser.role==='admin'?api('/service-calendar'):api('/project-tracking')
 ]);
 const p=d.projects||{},i=d.inspections||{};
 const projectTotal=Number(p.total)||0,inProgress=Number(p.in_progress)||0,completed=Number(p.completed)||0;
 const otherProjects=Math.max(0,projectTotal-inProgress-completed);
 const projectPercent=value=>projectTotal?Math.round(value/projectTotal*100):0;
 const inspectionBreakdown=[
  {key:'pass',label:'รายการผ่าน',value:Number(i.passed)||0,color:'#188a68'},
  {key:'fail',label:'รายการไม่ผ่าน',value:Number(i.failed)||0,color:'#d85d5d'},
  {key:'pending',label:'ยังไม่ตรวจ',value:Number(i.pending)||0,color:'#e4a344'},
  {key:'na',label:'ไม่เกี่ยวข้อง',value:Number(i.not_applicable)||0,color:'#9aadb1'}
 ];
 const inspectionTotal=inspectionBreakdown.reduce((sum,item)=>sum+item.value,0);
 let donutOffset=0;
 const donutStops=inspectionBreakdown.map(item=>{
  const start=donutOffset;
  donutOffset+=inspectionTotal?item.value/inspectionTotal*100:0;
  return `${item.color} ${start}% ${donutOffset}%`;
 });
 const donutBackground=inspectionTotal?`conic-gradient(${donutStops.join(',')})`:'conic-gradient(#e6eeee 0% 100%)';
 const dashboardEvents=currentUser.role==='admin'
  ?calendarResponse.events||[]
  :dashboardTrackingEvents(calendarResponse);
 const count=value=>new Intl.NumberFormat('th-TH').format(value);
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>สวัสดี ${esc(currentUser.name)} 👋</h3><p>ภาพรวมสถานะการตรวจสอบงานติดตั้งในระบบ</p></div><button class="btn primary" id="goProjects">ดูโครงการทั้งหมด →</button></div>
 <div class="stats dashboard-stats">
  <div class="stat dashboard-stat"><div class="dashboard-stat-top"><div class="label">โครงการทั้งหมด</div><span class="dashboard-stat-icon projects" aria-hidden="true">▦</span></div><div class="number">${count(projectTotal)}</div><div class="hint">โครงการในระบบ</div></div>
  <div class="stat dashboard-stat"><div class="dashboard-stat-top"><div class="label">กำลังดำเนินการ</div><span class="dashboard-stat-icon active" aria-hidden="true">↗</span></div><div class="number">${count(inProgress)}</div><div class="hint">รอตรวจและติดตามงาน</div></div>
  <div class="stat dashboard-stat"><div class="dashboard-stat-top"><div class="label">รายการผ่าน</div><span class="dashboard-stat-icon passed" aria-hidden="true">✓</span></div><div class="number">${count(Number(i.passed)||0)}</div><div class="hint">ผลตรวจที่บันทึกแล้ว</div></div>
  <div class="stat dashboard-stat"><div class="dashboard-stat-top"><div class="label">รายการไม่ผ่าน</div><span class="dashboard-stat-icon failed" aria-hidden="true">!</span></div><div class="number">${count(Number(i.failed)||0)}</div><div class="hint">ควรติดตามแก้ไข</div></div>
 </div>
 <div class="dashboard-insights">
  <section class="panel dashboard-analytics-panel">
   <div class="dashboard-section-heading"><div><p class="dashboard-kicker">PROJECT & INSPECTION</p><h3>ภาพรวมผลดำเนินงาน</h3></div><span class="dashboard-period">ข้อมูลปัจจุบัน</span></div>
   <div class="dashboard-chart-grid">
    <div class="dashboard-mini-chart">
     <div class="dashboard-chart-heading"><span class="dashboard-chart-icon project-chart-icon" aria-hidden="true">▥</span><div><h4>สถานะโครงการ</h4><p>สัดส่วนโครงการในระบบ</p></div></div>
     <div class="dashboard-project-total"><strong>${count(projectTotal)}</strong><span>โครงการทั้งหมด</span></div>
     <div class="dashboard-status-bars" role="img" aria-label="โครงการ ${projectTotal} รายการ กำลังดำเนินการ ${inProgress} เสร็จสิ้น ${completed} อื่น ๆ ${otherProjects}">
      <div class="dashboard-status-row"><div><span>กำลังดำเนินการ</span><b>${count(inProgress)}</b></div><div class="dashboard-bar-track"><span class="in-progress" style="width:${projectPercent(inProgress)}%"></span></div></div>
      <div class="dashboard-status-row"><div><span>เสร็จสิ้น</span><b>${count(completed)}</b></div><div class="dashboard-bar-track"><span class="completed" style="width:${projectPercent(completed)}%"></span></div></div>
      <div class="dashboard-status-row"><div><span>อื่น ๆ / ยังไม่เริ่ม</span><b>${count(otherProjects)}</b></div><div class="dashboard-bar-track"><span class="other" style="width:${projectPercent(otherProjects)}%"></span></div></div>
     </div>
    </div>
    <div class="dashboard-mini-chart dashboard-inspection-chart">
     <div class="dashboard-chart-heading"><span class="dashboard-chart-icon inspection-chart-icon" aria-hidden="true">◔</span><div><h4>ผลการตรวจ</h4><p>สรุปรายการตรวจทั้งหมด</p></div></div>
     <div class="dashboard-inspection-summary">
      <div class="dashboard-donut" role="img" aria-label="ผลตรวจรวม ${count(inspectionTotal)} รายการ" style="background:${donutBackground}"><div class="dashboard-donut-center"><strong>${count(inspectionTotal)}</strong><span>รายการ</span></div></div>
      <div class="dashboard-chart-legend">${inspectionBreakdown.map(item=>`<div class="dashboard-legend-item"><span class="dashboard-legend-dot ${item.key}"></span><span>${item.label}</span><b>${count(item.value)}</b></div>`).join('')}</div>
     </div>
    </div>
   </div>
  </section>
  <section class="panel dashboard-calendar-panel"><div id="dashboardCalendar"></div></section>
 </div>
 <div class="panel dashboard-recent-panel"><div class="panel-head"><div><p class="dashboard-kicker">LATEST PROJECTS</p><h3>โครงการล่าสุด</h3></div><button class="btn secondary" id="recentAll">ดูทั้งหมด</button></div><div id="recentProjects" class="project-grid"><div class="empty">กำลังโหลดข้อมูล...</div></div></div>`;
 $('#goProjects').onclick=()=>setPage('projects');$('#recentAll').onclick=()=>setPage('projects');
 let calendarMonth=new Date();calendarMonth.setDate(1);calendarMonth.setHours(0,0,0,0);
 const drawDashboardCalendar=()=>{
  const year=calendarMonth.getFullYear(),monthIndex=calendarMonth.getMonth(),monthKey=`${year}-${String(monthIndex+1).padStart(2,'0')}`;
  const firstDay=new Date(year,monthIndex,1).getDay(),daysInMonth=new Date(year,monthIndex+1,0).getDate();
  const monthEvents=dashboardEvents.filter(event=>String(event.date||'').startsWith(monthKey)).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.time||'').localeCompare(String(b.time||'')));
  const eventsByDate=new Map();
  monthEvents.forEach(event=>{const list=eventsByDate.get(event.date)||[];list.push(event);eventsByDate.set(event.date,list)});
  const now=new Date(),today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const cells=Array(firstDay).fill('<div class="dashboard-calendar-day empty" aria-hidden="true"></div>');
  for(let day=1;day<=daysInMonth;day++){
   const date=`${monthKey}-${String(day).padStart(2,'0')}`,dayEvents=eventsByDate.get(date)||[];
   const eventDescription=dayEvents.map(event=>event.title||'นัดหมาย').join(', ');
   cells.push(`<div class="dashboard-calendar-day ${date===today?'today':''} ${dayEvents.length?'has-events':''}" aria-label="${esc(`${day} ${eventDescription}`)}"><span class="dashboard-calendar-date">${day}</span><div class="dashboard-calendar-dots">${dayEvents.slice(0,3).map(event=>`<i class="${event.completed?'complete':event.type==='manual'?'manual':'scheduled'}" title="${esc(event.title||'นัดหมาย')}"></i>`).join('')}${dayEvents.length>3?`<small>+${dayEvents.length-3}</small>`:''}</div></div>`);
  }
  while(cells.length%7)cells.push('<div class="dashboard-calendar-day empty" aria-hidden="true"></div>');
  const futureEvents=monthEvents.filter(event=>String(event.date)>=today).slice(0,3);
  const typeLabels={installation:'นัดติดตั้ง',commissioning:'Commissioning',monthly_report:'รายงานเดือนแรก',annual_report:'รายงานประจำปี',cleaning:'ล้างแผง',manual:'นัดหมาย'};
  const agenda=futureEvents.length?futureEvents.map(event=>{
   const title=event.title||typeLabels[event.type]||'นัดหมาย';
   const details=[event.time,event.project_name||event.customer_name].filter(Boolean).map(esc).join(' · ');
   const dateLabel=new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short'}).format(new Date(`${event.date}T00:00:00`));
   return `<div class="dashboard-agenda-item"><span class="dashboard-agenda-date">${dateLabel}</span><div class="dashboard-agenda-copy"><b>${esc(title)}</b><small>${details||'กำหนดการบริการ'}</small></div>${event.project_id?`<button type="button" class="dashboard-open-event" data-id="${esc(event.project_id)}" aria-label="เปิดโครงการ ${esc(event.project_name||'')}">›</button>`:''}</div>`;
  }).join(''):'<div class="dashboard-calendar-empty">ไม่มีนัดหมายที่กำลังจะถึงในเดือนนี้</div>';
  const monthTitle=new Intl.DateTimeFormat('th-TH',{month:'long',year:'numeric'}).format(calendarMonth);
  const openLabel=currentUser.role==='admin'?'ปฏิทินบริการ':'ติดตามสถานะ';
  $('#dashboardCalendar').innerHTML=`<div class="dashboard-calendar-heading"><div><p class="dashboard-kicker">SCHEDULE</p><h3>ปฏิทินงาน</h3><p>${currentUser.role==='admin'?'นัดหมายและกำหนดการบริการ':'นัดติดตั้งและ Commissioning'}</p></div><button type="button" class="btn secondary" id="dashboardCalendarAll">${openLabel}</button></div><div class="dashboard-calendar-month"><button type="button" id="dashboardCalendarPrev" aria-label="เดือนก่อนหน้า">‹</button><b>${monthTitle}</b><button type="button" id="dashboardCalendarNext" aria-label="เดือนถัดไป">›</button></div><div class="dashboard-calendar-grid dashboard-calendar-weekdays">${['อา','จ','อ','พ','พฤ','ศ','ส'].map(day=>`<span>${day}</span>`).join('')}</div><div class="dashboard-calendar-grid">${cells.join('')}</div><div class="dashboard-agenda-heading"><h4>นัดหมายใกล้ถึง</h4><span class="tag">${monthEvents.length} รายการ</span></div><div class="dashboard-agenda">${agenda}</div>`;
  $('#dashboardCalendarPrev').onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);drawDashboardCalendar()};
  $('#dashboardCalendarNext').onclick=()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);drawDashboardCalendar()};
  $('#dashboardCalendarAll').onclick=()=>setPage(currentUser.role==='admin'?'service-calendar':'tracking');
  $$('.dashboard-open-event').forEach(button=>button.onclick=()=>openProject(button.dataset.id,'dashboard'));
 };
 drawDashboardCalendar();
 const rows=await api('/projects');$('#recentProjects').innerHTML=rows.slice(0,4).map(projectCard).join('')||'<div class="empty">ยังไม่มีโครงการ เริ่มต้นด้วยการสร้างโครงการใหม่</div>';wireProjectCards();
}
function dashboardTrackingEvents(projects){
 return projects.flatMap(project=>{
  const tracking=project.tracking||{},checks=tracking.checks||{};
  return [
   {type:'installation',date:tracking.installation_date,time:tracking.installation_time,title:'นัดติดตั้ง',completed:Boolean(checks.installation)},
   {type:'commissioning',date:tracking.commissioning_date,time:tracking.commissioning_time,title:'Commissioning',completed:Boolean(checks.commissioning)}
  ].filter(event=>/^\d{4}-\d{2}-\d{2}$/.test(event.date||'')).map(event=>({...event,project_id:project.id,project_name:project.project_name,project_code:project.project_code,customer_name:project.customer_name}));
 });
}
function workflowLabel(s){return lifecycleStageLabels[s]||({unassigned:'รอมอบหมาย',assigned:'มอบหมายแล้ว',in_progress:'กำลังดำเนินงาน',submitted:'รอตรวจรับ',changes_requested:'ส่งกลับแก้ไข',approved:'งานเสร็จสิ้น'})[s]||'รอมอบหมาย'}
function workflowClass(s){return ({completed:'pass',approved:'pass',warranty:'pass',submitted:'na',changes_requested:'fail',in_progress:'pending',assigned:'pending',unassigned:'pending'})[s]||'pending'}
function responsibleLine(name){const label=String.fromCodePoint(0x0e1c,0x0e39,0x0e49,0x0e23,0x0e31,0x0e1a,0x0e1c,0x0e34,0x0e14,0x0e0a,0x0e2d,0x0e1a,0x0e42,0x0e04,0x0e23,0x0e07,0x0e01,0x0e32,0x0e23);const waiting=String.fromCodePoint(0x0e23,0x0e2d,0x0e25,0x0e07,0x0e0a,0x0e37,0x0e48,0x0e2d);return `<p>${label}: <b>${esc(name||waiting)}</b></p>`}
function projectCard(p){
 const pct=p.item_count?Math.round((p.checked_count||0)/p.item_count*100):0;
 const mapLink=projectMapLink(p);
 return `<article class="project-card"><div class="project-top"><span class="project-code">${esc(p.project_code)}</span><span class="tag ${p.workflow_status==='approved'?'pass':p.workflow_status==='submitted'?'na':'pending'}">${workflowLabel(p.workflow_status)}</span></div><h3>${esc(p.project_name)}</h3><p>ลูกค้า: ${esc(p.customer_name||'-')}</p><p>สถานที่ติดตั้ง: ${esc(p.site_address||'-')}</p>${mapLink?`<a class="btn secondary" href="${esc(mapLink)}" target="_blank" rel="noopener noreferrer">ดูแผนที่</a>`:''}${responsibleLine(p.responsible_names||p.assigned_worker_name)}<div class="progress"><span style="width:${pct}%"></span></div><p>ตรวจแล้ว ${p.checked_count||0} จาก ${p.item_count||0} รายการ (${pct}%)</p><div class="card-actions">${currentUser.role==='admin'&&p.workflow_status!=='changes_requested'?`<button class="btn secondary request-project-changes" data-id="${p.id}">ส่งแก้งาน</button>`:''}${currentUser.role==='admin'?`<button class="btn danger delete-project" data-id="${p.id}" data-name="${esc(p.project_name)}" data-code="${esc(p.project_code)}">ลบโครงการ</button>`:''}</div></article>`;
}
function projectMapLink(project){
 const savedUrl=normalizeGoogleMapsUrl(project.site_map_url);
 if(savedUrl)return savedUrl;
 if(project.site_latitude==null||project.site_longitude==null||project.site_latitude===''||project.site_longitude==='')return '';
 const latitude=Number(project.site_latitude),longitude=Number(project.site_longitude);
 return Number.isFinite(latitude)&&Number.isFinite(longitude)?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`:'';
}
function normalizeGoogleMapsUrl(value){
 const text=String(value||'').trim();
 if(!text)return '';
 try{
  const url=new URL(text);
  const hostname=url.hostname.toLowerCase();
  const isGoogleMapsDomain=hostname==='google.com'||hostname.endsWith('.google.com');
  const isShortMapsDomain=hostname==='maps.app.goo.gl'||(hostname==='goo.gl'&&url.pathname.toLowerCase().startsWith('/maps'));
  return url.protocol==='https:'&&(isGoogleMapsDomain||isShortMapsDomain)?url.href:'';
 }catch{return ''}
}
function wireProjectCards(){
 $$('.request-project-changes').forEach(b=>b.onclick=()=>reviewProject(b.dataset.id,'changes_requested',projects));
 $$('.delete-project').forEach(b=>b.onclick=()=>deleteProject(b.dataset.id,b.dataset.name,b.dataset.code));
}
async function deleteProject(id,name,code){
 if(currentUser.role!=='admin')return;
 if(!window.confirm(`ต้องการลบโครงการ "${name}" (${code}) หรือไม่?\n\nข้อมูลโครงการ ผลการตรวจ แบบสำรวจหน้างาน และรายการอุปกรณ์ที่เกี่ยวข้องจะถูกลบอย่างถาวร และไม่สามารถกู้คืนได้`))return;
 const button=$(`.delete-project[data-id="${CSS.escape(String(id))}"]`);
 if(button)button.disabled=true;
 try{
  await api('/projects/'+encodeURIComponent(id),{method:'DELETE'});
  if(String(currentProject)===String(id))currentProject=null;
  showNotice('ลบโครงการเรียบร้อยแล้ว');
  await renderPage();
 }catch(error){
  showNotice(error.message,true);
  if(button)button.disabled=false;
 }
}

function $$(s){return [...document.querySelectorAll(s)]}
async function projects(){
 const rows=await api('/projects');
 const isWorker=currentUser.role==='field_worker';
 const title=isWorker?'โครงการที่ผู้ดูแลมอบหมาย':'โครงการตรวจสอบ';
 const description=isWorker?'เลือกโครงการเพื่อสำรวจหน้างานหรือตรวจสอบการติดตั้ง':'สร้างและจัดการโครงการสำหรับทีมงานลงพื้นที่';
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>${title}</h3><p>${description}</p></div>${currentUser.role==='admin'?'<button id="newProject" class="btn primary">+ สร้างโครงการ</button>':''}</div><div class="project-grid">${rows.map(projectCard).join('')||'<div class="empty">ยังไม่มีโครงการ</div>'}</div>`;
 wireProjectCards();if($('#newProject'))$('#newProject').onclick=projectModal;
}
async function completedProjects(){
 const rows=await api('/projects?status=completed');
 const description=currentUser.role==='admin'?'โครงการที่ผู้ดูแลตรวจรับและรับรองแล้ว':'โครงการที่ตรวจรับและรับรองเสร็จสิ้นแล้ว';
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>งานเสร็จสิ้น</h3><p>${description}</p></div><span class="tag pass">${rows.length} โครงการ</span></div><div class="project-grid">${rows.map(projectCard).join('')||'<div class="empty">ยังไม่มีโครงการที่เสร็จสิ้น</div>'}</div>`;
 wireProjectCards();
}
async function stageProjects(){
 const page=projectStagePages[currentPage];
 const rows=await api('/projects');
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>${page.title}</h3><p>เลือกโครงการเพื่อเปิด${page.title}และทำงานต่อในขั้นตอนที่เลือก</p></div></div><div class="panel stage-project-list"><label>ค้นหาโครงการ<input id="stageProjectSearch" type="search" placeholder="ชื่อโครงการ รหัส ลูกค้า หรือสถานที่"></label><div id="stageProjectResults"></div></div>`;
 const results=$('#stageProjectResults');
 const drawRows=()=>{
  const search=$('#stageProjectSearch').value.trim().toLocaleLowerCase();
  const filtered=rows.filter(project=>[project.project_code,project.project_name,project.customer_name,project.site_address].join(' ').toLocaleLowerCase().includes(search));
  results.innerHTML=filtered.length?`<div class="table-wrap"><table class="stage-project-table"><thead><tr><th>โครงการ</th><th>ลูกค้า / สถานที่</th><th>สถานะโครงการ</th><th>ตรวจติดตั้ง</th><th></th></tr></thead><tbody>${filtered.map(project=>{
   const total=Number(project.item_count)||0,checked=Number(project.checked_count)||0,pct=total?Math.round(checked/total*100):0;
   const assignedCutSheetButtons=currentPage==='cut-sheet-projects'?`<button class="btn secondary open-assigned-cut-sheet" data-id="${esc(project.id)}" data-assignee="installer">ตัดสต็อกผู้ติดตั้ง</button><button class="btn secondary open-assigned-cut-sheet" data-id="${esc(project.id)}" data-assignee="contractor">ตัดสต็อกผู้รับเหมา</button>`:'';
   const stageActionButton=currentPage==='cut-sheet-projects'?'':`<button class="btn primary open-stage-project" data-id="${esc(project.id)}">${page.action}</button>`;
   return `<tr><td><b>${esc(project.project_name)}</b><div class="small muted">${esc(project.project_code)}</div></td><td>${esc(project.customer_name||'-')}<div class="small muted">${esc(project.site_address||'ไม่ระบุที่อยู่')}</div></td><td><span class="tag ${workflowClass(project.workflow_status)}">${workflowLabel(project.workflow_status)}</span></td><td>${checked}/${total} รายการ<div class="small muted">${pct}%</div></td><td><div class="stage-project-actions">${stageActionButton}${assignedCutSheetButtons}</div></td></tr>`;
  }).join('')}</tbody></table></div>`:'<div class="empty">ไม่พบโครงการที่ตรงกับคำค้นหา</div>';
  $$('.open-stage-project').forEach(button=>button.onclick=()=>openProject(button.dataset.id,currentPage));
  $$('.open-assigned-cut-sheet').forEach(button=>button.onclick=()=>openProject(button.dataset.id,currentPage,'cut-sheet-projects',button.dataset.assignee).catch(error=>showNotice(error.message,true)));
 };
 $('#stageProjectSearch').addEventListener('input',drawRows);
 drawRows();
}
async function projectTracking(){
 const rows=await api('/project-tracking');
 const trackingChecks=[
  ['preliminary_info','ได้ข้อมูลเบื้องต้น'],['customer_contacted','โทรติดต่อลูกค้า'],
  ['survey','สำรวจ'],['survey_documents','เอกสารสำรวจ'],['quotation','ออกใบเสนอราคา'],
  ['waiting_close','รอปิดดีล'],['deal','ดีล'],['deposit_invoice','ทำใบเก็บมัดจำ'],
  ['first_payment','1st Payment'],['installation','นัดวันติดตั้ง'],
  ['commissioning','Commissioning'],['handover','ใบส่งมอบ'],['final_payment','Final Payment']
 ];
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>ติดตามสถานะโครงการ</h3><p>ติ๊กงานที่ดำเนินการแล้ว เพิ่มหมายเหตุ และกดบันทึกแยกตามลูกค้า</p></div></div><div class="tracking-scroll-region"><div class="tracking-filters"><label>ค้นหาโครงการ<input id="trackingSearch" type="search" placeholder="ชื่อโครงการ รหัสโครงการ หรือลูกค้า"></label></div><div id="trackingResults"></div></div>`;
 const results=$('#trackingResults');
 const drawRows=()=>{
  const search=$('#trackingSearch').value.trim().toLocaleLowerCase();
  const filtered=rows.filter(project=>[project.project_code,project.project_name,project.customer_name,project.site_address].join(' ').toLocaleLowerCase().includes(search));
  results.innerHTML=filtered.length?`<div class="panel tracking-checklist-panel"><div class="table-wrap"><table class="tracking-checklist-table"><colgroup><col class="tracking-col-customer">${trackingChecks.map(([key])=>`<col class="${key==='installation'||key==='commissioning'?'tracking-col-appointment':'tracking-col-check'}">`).join('')}<col class="tracking-col-note"><col class="tracking-col-save"></colgroup><thead><tr><th>ชื่อลูกค้า</th>${trackingChecks.map(([,label])=>`<th>${label}</th>`).join('')}<th>หมายเหตุ</th><th>บันทึก</th></tr></thead><tbody>${filtered.map(project=>{
   const data=project.tracking||{},checks=data.checks||{};
   const checkInput=key=>`<input type="checkbox" data-tracking-check="${key}" aria-label="${trackingChecks.find(([check])=>check===key)?.[1]||key}" ${checks[key]?'checked':''}>`;
   const checkCell=key=>`<td class="tracking-check-cell">${checkInput(key)}</td>`;
   const cells=trackingChecks.map(([key])=>{
    if(key==='installation'||key==='commissioning'){
     return `<td class="tracking-date-cell"><label>วันที่<input type="date" data-tracking-field="${key}_date" value="${esc(data[`${key}_date`]||'')}"></label><label>เวลา<input type="time" data-tracking-field="${key}_time" value="${esc(data[`${key}_time`]||'')}"></label>${checkInput(key)}</td>`;
    }
    return checkCell(key);
   }).join('');
   return `<tr data-tracking-project="${esc(project.id)}"><td class="tracking-customer-cell"><b>${esc(project.customer_name||'-')}</b><div class="small muted">${esc(project.project_name)} · ${esc(project.project_code)}</div></td>${cells}<td class="tracking-note-cell"><textarea data-tracking-field="note" rows="3" maxlength="2000" placeholder="เพิ่มหมายเหตุ">${esc(data.note||'')}</textarea></td><td class="tracking-save-cell"><button type="button" class="btn primary tracking-save">บันทึก</button><div class="tracking-save-status" aria-live="polite"></div></td></tr>`;
  }).join('')}</tbody></table></div></div>`:'<div class="empty">ไม่พบโครงการที่ตรงกับคำค้นหา</div>';
  $$('#trackingResults [data-tracking-project]').forEach(row=>{
   const save=async()=>{
    const project=rows.find(item=>String(item.id)===row.dataset.trackingProject);
    if(!project)return;
    const inputs=[...row.querySelectorAll('input,textarea,button')],button=row.querySelector('.tracking-save'),status=row.querySelector('.tracking-save-status');
    const tracking={checks:Object.fromEntries(trackingChecks.map(([key])=>[key,Boolean(row.querySelector(`[data-tracking-check="${key}"]`).checked)]))};
    row.querySelectorAll('[data-tracking-field]').forEach(input=>tracking[input.dataset.trackingField]=input.value);
    inputs.forEach(input=>input.disabled=true);button.textContent='กำลังบันทึก…';status.textContent='';status.classList.remove('bad');
    try{
     const response=await api(`/projects/${encodeURIComponent(project.id)}/tracking`,{method:'PUT',body:JSON.stringify(tracking)});
     project.tracking=response.tracking;status.textContent='บันทึกแล้ว';
    }catch(error){status.textContent='บันทึกไม่สำเร็จ';status.classList.add('bad');showNotice(error.message,true,false)}
    finally{inputs.forEach(input=>input.disabled=false);button.textContent='บันทึก'}
   };
   row.querySelector('.tracking-save').addEventListener('click',save);
  });
 };
 $('#trackingSearch').addEventListener('input',drawRows);
 drawRows();
}
async function serviceCalendar(){
 const response=await api('/service-calendar'),events=response.events||[];
 const month=new Date();month.setDate(1);month.setHours(0,0,0,0);
 const typeLabels={installation:'นัดติดตั้ง',commissioning:'Commissioning',monthly_report:'รายงานเดือนแรก',annual_report:'รายงานประจำปี',cleaning:'ล้างแผง'};
 const draw=()=>{
  const year=month.getFullYear(),monthIndex=month.getMonth(),monthKey=`${year}-${String(monthIndex+1).padStart(2,'0')}`;
  const firstDay=new Date(year,monthIndex,1).getDay(),daysInMonth=new Date(year,monthIndex+1,0).getDate();
  const monthEvents=events.filter(event=>String(event.date||'').startsWith(monthKey));
  const cells=Array(firstDay).fill('<div class="calendar-day calendar-day-empty"></div>');
  for(let day=1;day<=daysInMonth;day++){
   const date=`${monthKey}-${String(day).padStart(2,'0')}`;
   const dayEvents=monthEvents.filter(event=>event.date===date);
   cells.push(`<div class="calendar-day"><span class="calendar-day-number">${day}</span>${dayEvents.map(event=>`<button type="button" class="calendar-event ${event.completed?'is-complete':''}" ${event.project_id?`data-project-id="${esc(event.project_id)}"`:''} title="${esc(event.project_name||event.title)}">${event.time?`<b>${esc(event.time)}</b> `:''}${esc(typeLabels[event.type]||event.title)}${event.project_name?` · ${esc(event.project_name)}`:''}</button>`).join('')}</div>`);
  }
  while(cells.length%7)cells.push('<div class="calendar-day calendar-day-empty"></div>');
  $('#pageContent').innerHTML=`<div class="page-head"><div><h3>ปฏิทินดูแลหลังติดตั้ง</h3><p>นัดติดตั้ง Commissioning ล้างแผง และกำหนดทำรายงานประหยัดไฟ</p></div><div class="calendar-page-actions"><button class="btn primary" id="addCalendarEvent">+ เพิ่มนัดหมาย</button><div class="calendar-controls"><button class="btn secondary" id="calendarPrev" aria-label="เดือนก่อนหน้า">‹</button><b>${new Intl.DateTimeFormat('th-TH',{month:'long',year:'numeric'}).format(month)}</b><button class="btn secondary" id="calendarNext" aria-label="เดือนถัดไป">›</button></div></div></div><div class="panel"><div class="calendar-grid calendar-weekdays">${['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'].map(day=>`<div>${day}</div>`).join('')}</div><div class="calendar-grid">${cells.join('')}</div></div><div class="panel"><div class="panel-head"><h3>กำหนดการเดือนนี้</h3><span class="tag">${monthEvents.length} รายการ</span></div>${monthEvents.length?`<div class="table-wrap"><table><thead><tr><th>วันที่</th><th>เวลา</th><th>รายการ</th><th>โครงการ</th><th>สถานะ</th><th></th></tr></thead><tbody>${monthEvents.map(event=>`<tr><td>${new Date(`${event.date}T00:00:00`).toLocaleDateString('th-TH')}</td><td>${esc(event.time||'-')}</td><td>${esc(event.title)}</td><td>${esc(event.project_name||'-')}<div class="small muted">${esc(event.customer_name||'')}</div></td><td><span class="tag ${event.completed?'pass':'pending'}">${event.completed?'เสร็จแล้ว':'ถึงกำหนด'}</span></td><td>${event.project_id?`<button class="btn secondary calendar-open" data-id="${esc(event.project_id)}">ดูโครงการ</button>`:''}${event.source==='manual'?`<button class="btn danger calendar-delete" data-id="${esc(event.id)}">ลบ</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">ไม่มีรายการในเดือนนี้</div>'}</div>`;
  $('#addCalendarEvent').onclick=()=>addCalendarEvent(events,month,draw);
  $('#calendarPrev').onclick=()=>{month.setMonth(month.getMonth()-1);draw()};
  $('#calendarNext').onclick=()=>{month.setMonth(month.getMonth()+1);draw()};
  $$('.calendar-open').forEach(button=>button.onclick=()=>openProject(button.dataset.id,'service-calendar'));
  $$('.calendar-event[data-project-id]').forEach(button=>button.onclick=()=>openProject(button.dataset.projectId,'service-calendar'));
  $$('.calendar-delete').forEach(button=>button.onclick=async()=>{
   if(!confirm('ลบนัดหมายนี้ใช่หรือไม่?'))return;
   try{await api(`/calendar-events/${encodeURIComponent(button.dataset.id)}`,{method:'DELETE'});const index=events.findIndex(event=>event.source==='manual'&&String(event.id)===button.dataset.id);if(index>=0)events.splice(index,1);draw()}catch(error){showNotice(error.message,true)}
  });
 };
 draw();
}
async function addCalendarEvent(events,month,refresh){
 const projects=await api('/projects');
 const today=new Date(),date=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
 modal(`<div class="modal-head"><h3>เพิ่มนัดหมายในปฏิทิน</h3><button class="close-btn" id="closeCalendarEvent">✕</button></div><p class="small muted">เพิ่มรายการได้โดยไม่ต้องกรอกหน้าติดตามสถานะโครงการ</p><form id="calendarEventForm"><div class="field-grid"><label class="wide">หัวข้อนัดหมาย *<input name="title" required maxlength="200" placeholder="เช่น นัดติดตั้ง, เข้าพบลูกค้า"></label><label>วันที่ *<input name="date" type="date" required value="${date}"></label><label>เวลา<input name="time" type="time"></label><label class="wide">ผูกกับโครงการ (ไม่บังคับ)<select name="project_id"><option value="">นัดหมายทั่วไป</option>${projects.map(project=>`<option value="${esc(project.id)}">${esc(project.project_name)} (${esc(project.project_code)})</option>`).join('')}</select></label><label class="wide">หมายเหตุ<textarea name="note" rows="3" maxlength="2000"></textarea></label></div><p id="calendarEventError" class="error" role="alert"></p><div class="form-actions"><button type="button" class="btn ghost" id="cancelCalendarEvent">ยกเลิก</button><button type="submit" class="btn primary">บันทึกนัดหมาย</button></div></form>`);
 const close=()=>closeModal();
 $('#closeCalendarEvent').onclick=close;$('#cancelCalendarEvent').onclick=close;
 $('#calendarEventForm').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget,payload=Object.fromEntries(new FormData(form));
  const button=form.querySelector('[type="submit"]');button.disabled=true;
  try{
   const response=await api('/calendar-events',{method:'POST',body:JSON.stringify(payload)});
   events.push(response.event);
   const eventDate=new Date(`${response.event.date}T00:00:00`);
   month.setFullYear(eventDate.getFullYear(),eventDate.getMonth(),1);
   close();refresh();
  }catch(error){$('#calendarEventError').textContent=error.message;button.disabled=false}
 };
}
function modal(content){$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${content}</div></div>`}
function closeModal(){$('#modalRoot').innerHTML=''}
async function projectModal(){
 modal(`<div class="modal-head"><h3>สร้างโครงการ</h3><button class="close-btn" id="closeModal" aria-label="ปิด">&times;</button></div><form id="projectForm"><div class="field-grid"><label>รหัสโครงการ *<input name="project_code" required></label><label>ชื่อโครงการ *<input name="project_name" required></label><label>ชื่อลูกค้า<input name="customer_name"></label><label class="wide">สถานที่ติดตั้ง<textarea name="site_address" rows="2"></textarea></label><label class="wide">ลิงก์ Google Maps<input name="site_map_url" type="url" maxlength="2048" placeholder="วางลิงก์ Google Maps ของสถานที่ติดตั้ง" autocomplete="url"><span class="small muted">วางลิงก์แชร์ตำแหน่งบ้านลูกค้า เพื่อให้ทีมงานเปิดดูแผนที่จากโครงการได้</span></label></div><p id="projectFormError" class="error" role="alert"></p><p class="small muted">ทีมงานสามารถเปิดโครงการเพื่อสำรวจหน้างานหรือตรวจสอบการติดตั้งได้</p><div class="form-actions"><button type="button" class="btn ghost" id="cancelModal">ยกเลิก</button><button class="btn primary">สร้างโครงการ</button></div></form>`);
 $('#closeModal').onclick=closeModal;$('#cancelModal').onclick=closeModal;
 $('#projectForm').onsubmit=async event=>{event.preventDefault();const payload=Object.fromEntries(new FormData(event.currentTarget));const mapUrl=normalizeGoogleMapsUrl(payload.site_map_url);if(payload.site_map_url&&!mapUrl){$('#projectFormError').textContent='กรุณากรอกลิงก์ Google Maps ที่ขึ้นต้นด้วย HTTPS ให้ถูกต้อง';return}payload.site_map_url=mapUrl;try{await api('/projects',{method:'POST',body:JSON.stringify(payload)});closeModal();showNotice('สร้างโครงการเรียบร้อยแล้ว');projects()}catch(error){showNotice(error.message,true)}};
}
async function openProject(id,returnPage=currentProjectReturnPage,stagePage=returnPage,cutSheetAssignee=''){
 currentProjectReturnPage=returnPage;
 currentCutSheetAssignee=cutSheetAssignee;
 document.querySelectorAll('.saved-photo[data-object-url]').forEach(image=>URL.revokeObjectURL(image.dataset.objectUrl));
 document.querySelectorAll('.survey-photo-card img').forEach(image=>{if(image.src.startsWith('blob:'))URL.revokeObjectURL(image.src)});
 const sameProject=String(currentProject)===String(id);currentProject=id;if(projectStagePages[stagePage]){currentWorkStage=projectStagePages[stagePage].stage;if(currentWorkStage==='boq')currentBoqSection=projectStagePages[stagePage].boqSection||'installer'}else if(!sameProject)currentWorkStage='survey';
 const lifecycleDefaults={stage:'lead',customer_contact_name:'',customer_phone:'',customer_email:'',utility_account_number:'',monthly_consumption_kwh:null,survey_summary:'',equipment:[],quote_total:null,quote_valid_until:'',quote_accepted_at:'',deposit_paid:false,deposit_paid_at:'',installation_scheduled_date:'',installation_completed_date:'',handover_date:'',balance_paid:false,balance_paid_at:'',utility_permit_status:'not_started',utility_permit_submitted_at:'',utility_permit_approved_at:'',warranty_start_date:'',monthly_report:null,annual_reports:[],cleanings:[]};
 const cutSheetPath=currentCutSheetAssignee?`/projects/${id}/equipment-cut-sheet/${currentCutSheetAssignee}`:`/projects/${id}/equipment-cut-sheet`;
 const [d,surveyResponse,cutSheetResponse,boqResponse,lifecycleResponse]=await Promise.all([api('/projects/'+id),api('/projects/'+id+'/survey'),api(cutSheetPath),api('/projects/'+id+'/boq'),currentUser.role==='admin'?api('/projects/'+id+'/lifecycle'):Promise.resolve({lifecycle:lifecycleDefaults,stages:[]})]);
 const lifecycle={...lifecycleDefaults,...lifecycleResponse.lifecycle};
 currentWorkflow=d.project.workflow_status;currentCanEditProject=currentUser.role==='field_worker'&&['unassigned','assigned','in_progress','changes_requested'].includes(currentWorkflow);
 const grouped={};d.items.forEach(i=>(grouped[i.category_name]??=[]).push(i));
 const workflowActions=currentCanEditProject?`<div class="project-workflow-actions">${currentWorkflow==='changes_requested'?'<button id="editProject" class="btn secondary">แก้ไขโครงการ</button> ':''}<button id="submitProject" class="btn primary">ส่งโครงการให้ตรวจรับ</button></div>`:currentUser.role==='admin'&&currentWorkflow==='submitted'?'<div class="project-workflow-actions"><button id="approveProject" class="btn primary">รับรองโครงการ</button></div>':currentUser.role==='admin'&&currentWorkflow==='approved'?'<div class="project-workflow-actions"><button id="enableApprovedEdit" class="btn secondary">เปิดให้ผู้ลงพื้นที่แก้ไข</button></div>':'';
 const surveyLabel=String.fromCodePoint(0x0e15,0x0e23,0x0e27,0x0e08,0x20,0x0e1e,0x0e37,0x0e49,0x0e19,0x0e17,0x0e35,0x0e48,0x0e2b,0x0e19,0x0e49,0x0e32,0x0e07,0x0e32,0x0e19);
 const installLabel=String.fromCodePoint(0x0e25,0x0e07,0x20,0x0e1e,0x0e37,0x0e49,0x0e19,0x0e17,0x0e35,0x0e48,0x20,0x0e15,0x0e34,0x0e14,0x0e15,0x0e31,0x0e49,0x0e07,0x0e2d,0x0e38,0x0e1b,0x0e01,0x0e23,0x0e13,0x0e4c);
 $('#pageTitle').textContent='รายละเอียดโครงการ';
 const mapLink=projectMapLink(d.project);
 const canEditSurvey=currentWorkflow!=='approved';
 const canEditCutSheet=currentWorkflow!=='approved'&&(currentUser.role==='admin'||currentCanEditProject);
 const canEditBoq=currentWorkflow!=='approved'&&(currentUser.role==='admin'||currentCanEditProject);
 $('#pageContent').innerHTML=`
  <div class="project-detail-header panel">
   <div class="project-detail-toolbar">
    <button id="backProjects" class="btn ghost">← กลับหน้ารายการ</button>
    <span class="tag ${workflowClass(currentWorkflow)}">${workflowLabel(currentWorkflow)}</span>
    ${currentUser.role==='admin'?'<button id="deleteProject" class="btn danger">ลบโครงการ</button>':''}
   </div>
   <h3 class="project-detail-title">${esc(d.project.project_name)}</h3>
   <div class="project-detail-meta">
    <div class="project-meta-item"><span>รหัสโครงการ</span><b>${esc(d.project.project_code)}</b></div>
    <div class="project-meta-item"><span>ลูกค้า</span><b>${esc(d.project.customer_name||'-')}</b></div>
    <div class="project-meta-item project-meta-wide"><span>สถานที่ติดตั้ง</span><b>${esc(d.project.site_address||'ไม่ระบุสถานที่')}</b></div>
    <div class="project-meta-item project-meta-wide"><span>ผู้รับผิดชอบโครงการ</span><b>${esc(d.project.responsible_names||d.project.assigned_worker_name||'รอมอบหมาย')}</b></div>
   </div>
   ${mapLink?`<a class="btn secondary project-map-link" href="${esc(mapLink)}" target="_blank" rel="noopener noreferrer">ดูตำแหน่งใน Google Maps</a>`:''}
  </div>
  ${d.project.review_note?`<div class="panel"><b>หมายเหตุจากผู้ตรวจ</b><p>${esc(d.project.review_note)}</p></div>`:''}
  ${currentUser.role==='field_worker'&&!currentCanEditProject?'<div class="notice">รายการตรวจติดตั้งถูกล็อกหลังส่งตรวจรับ แต่ยังบันทึกแบบสำรวจหน้างานได้จนกว่าจะรับรองโครงการ</div>':''}
  ${workflowActions}
  <div class="stats">
   <div class="stat"><div class="label">รายการตรวจทั้งหมด</div><div class="number">${d.items.length}</div></div>
   <div class="stat"><div class="label">ผ่าน</div><div class="number">${d.items.filter(i=>i.result==='pass').length}</div></div>
   <div class="stat"><div class="label">ไม่ผ่าน</div><div class="number">${d.items.filter(i=>i.result==='fail').length}</div></div>
   <div class="stat"><div class="label">ยังไม่ตรวจ</div><div class="number">${d.items.filter(i=>i.result==='pending').length}</div></div>
  </div>
  <div id="surveyStage" class="work-stage">${surveySection(surveyResponse.survey,canEditSurvey,d.project)}</div>
  <div id="boqStage" class="work-stage" hidden>${projectBoq(boqResponse.items,canEditBoq,currentBoqSection)}</div>
  <div id="installationStage" class="work-stage" hidden><div class="panel"><div class="panel-head"><div><h3>ลงพื้นที่ติดตั้งอุปกรณ์</h3><p class="small muted">รายการตรวจสอบและผลการติดตั้ง</p></div><button type="button" class="btn secondary export-project-pdf" data-export-pdf="installation">สร้าง PDF</button></div><div id="inspectionList">${Object.entries(grouped).map(([name,items])=>`<div class="check-group"><h3>${esc(name)} <span class="tag">${items.length} รายการ</span></h3>${items.map(checkCard).join('')}</div>`).join('')||'<div class="empty">ยังไม่มีรายการตรวจติดตั้ง</div>'}</div></div></div>
  <div id="cutSheetStage" class="work-stage" hidden>${equipmentCutSheet(cutSheetResponse.items,canEditCutSheet,currentCutSheetAssignee)}</div>
  ${currentUser.role==='admin'?`<div id="lifecycleStage" class="work-stage" hidden>${projectLifecycle(lifecycle,lifecycleResponse.stages)}</div>`:''}`;
 $('#backProjects').onclick=()=>setPage(returnPage);if($('#deleteProject'))$('#deleteProject').onclick=()=>deleteProject(id,d.project.project_name,d.project.project_code);
 if($('#editProject'))$('#editProject').onclick=()=>{currentWorkStage='installation';openProject(id).then(()=>$('#installationStage').scrollIntoView({behavior:'smooth',block:'start'})).catch(error=>showNotice(error.message,true))};
 if($('#submitProject'))$('#submitProject').onclick=async()=>{try{await api('/projects/'+id+'/submit',{method:'POST',body:'{}'});showNotice('ส่งโครงการให้ผู้ดูแลตรวจรับแล้ว');openProject(id)}catch(e){showNotice(e.message,true)}};
 if($('#approveProject'))$('#approveProject').onclick=()=>reviewProject(id,'approved');if($('#enableApprovedEdit'))$('#enableApprovedEdit').onclick=()=>reviewProject(id,'changes_requested');
 wireWorkStages(id,lifecycle);wireCheckCards();
}
const lifecycleStageLabels={lead:'พูดคุยลูกค้า',survey:'สำรวจหน้างาน',quotation:'เสนอราคา',deposit:'รอ/รับมัดจำ 50%',installation_scheduled:'นัดวันติดตั้ง',installation:'ติดตั้ง',handover:'ส่งมอบงาน',balance_payment:'เรียกเก็บเงินส่วนที่เหลือ',utility_permit:'ขออนุญาตการไฟฟ้า',warranty:'รับประกันและดูแล',completed:'ปิดงาน'};
function lifecycleDateAfter(value,years){
 if(!value)return '';
 const date=new Date(`${value}T00:00:00`);
 const day=date.getDate();
 date.setDate(1);date.setFullYear(date.getFullYear()+years);
 const lastDay=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();
 date.setDate(Math.min(day,lastDay));
 return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function projectLifecycle(data,stages=[]){
 const options=stages.length?stages.map(stage=>`<option value="${esc(stage.value)}" ${data.stage===stage.value?'selected':''}>${esc(stage.label)}</option>`).join(''):Object.entries(lifecycleStageLabels).map(([value,label])=>`<option value="${value}" ${data.stage===value?'selected':''}>${label}</option>`).join('');
 const equipment=data.equipment.length?data.equipment:[];
 const annualReports=[1,2,3].map(year=>data.annual_reports.find(report=>Number(report.year)===year)||{year,period_start:'',period_end:'',energy_generated_kwh:'',bill_before:'',bill_after:'',saving_amount:''});
 const cleanings=[1,2,3].map(year=>data.cleanings.find(item=>Number(item.year)===year)||{year,scheduled_date:lifecycleDateAfter(data.installation_completed_date,year),completed:false,completed_date:''});
 const report=data.monthly_report||{period_start:'',period_end:'',energy_generated_kwh:'',bill_before:'',bill_after:'',saving_amount:''};
 return `<div class="panel lifecycle-overview"><div class="panel-head"><div><h3>วงจรงานลูกค้าและรับประกัน</h3><p class="small muted">บันทึกข้อมูลการขาย บริหารงานติดตั้ง และติดตามบริการหลังการขาย 3 ปี</p></div><label>ขั้นตอนปัจจุบัน<select name="stage" form="lifecycleForm">${options}</select></label></div><div class="lifecycle-documents"><b>เอกสารโครงการ</b>${[['quotation','ใบเสนอราคา'],['deposit','ใบแจ้งมัดจำ 50%'],['handover','ใบส่งมอบงาน'],['balance','ใบแจ้งชำระส่วนที่เหลือ'],['permit','ข้อมูลขออนุญาตการไฟฟ้า'],['monthly-savings','รายงานเดือนแรก'],['annual-savings','รายงานประจำปี'],['cleaning-schedule','ปฏิทินล้างแผง']].map(([kind,label])=>`<button type="button" class="btn secondary lifecycle-document" data-kind="${kind}">${label} PDF</button>`).join('')}</div><form id="lifecycleForm"><section class="lifecycle-section"><h3>1. ข้อมูลลูกค้าและสำรวจ</h3><div class="field-grid"><label>ชื่อผู้ติดต่อ<input name="customer_contact_name" maxlength="150" value="${esc(data.customer_contact_name)}"></label><label>เบอร์โทรศัพท์<input name="customer_phone" maxlength="40" type="tel" value="${esc(data.customer_phone)}"></label><label>อีเมล<input name="customer_email" maxlength="190" type="email" value="${esc(data.customer_email)}"></label><label>หน่วยไฟเฉลี่ยต่อเดือน (kWh)<input name="monthly_consumption_kwh" type="number" min="0" step="any" value="${esc(data.monthly_consumption_kwh??'')}"></label><label>เลขหมายผู้ใช้ไฟ<input name="utility_account_number" maxlength="80" value="${esc(data.utility_account_number||'')}"></label><label class="wide">สรุปการพูดคุย/สำรวจหน้างาน<textarea name="survey_summary" rows="3" maxlength="10000">${esc(data.survey_summary)}</textarea></label></div><p class="small muted">ที่อยู่โครงการและข้อมูลลูกค้าหลักแก้ไขได้จากข้อมูลโครงการ</p></section><section class="lifecycle-section"><div class="panel-head"><h3>2. BOQ และราคาเสนอ</h3><button type="button" id="addLifecycleEquipment" class="btn secondary">＋ เพิ่มอุปกรณ์</button></div><div id="lifecycleEquipmentRows">${equipment.map(lifecycleEquipmentRow).join('')||'<div class="empty" id="lifecycleEquipmentEmpty">ยังไม่มีรายการ BOQ</div>'}</div><div class="field-grid lifecycle-commercial"><label>ยอดเสนอราคารวม (บาท)<input name="quote_total" type="number" min="0" step="0.01" value="${esc(data.quote_total??'')}"></label><label>ใบเสนอราคายืนถึง<input name="quote_valid_until" type="date" value="${esc(data.quote_valid_until)}"></label><label>ลูกค้าตกลงวันที่<input name="quote_accepted_at" type="date" value="${esc(data.quote_accepted_at)}"></label></div><div id="lifecyclePaymentSummary" class="notice lifecycle-payment-summary"></div></section><section class="lifecycle-section"><h3>3. มัดจำและกำหนดติดตั้ง</h3><p class="small muted">ระบบแบ่งยอดเป็นมัดจำ 50% และส่วนที่เหลือ 50% จากยอดเสนอราคารวม</p><div class="field-grid"><label class="checkbox-field"><input name="deposit_paid" type="checkbox" ${data.deposit_paid?'checked':''}> รับชำระมัดจำ 50% แล้ว</label><label>วันที่รับมัดจำ<input name="deposit_paid_at" type="date" value="${esc(data.deposit_paid_at)}"></label><label>วันนัดติดตั้ง<input name="installation_scheduled_date" type="date" value="${esc(data.installation_scheduled_date)}"></label><label>วันที่ติดตั้งเสร็จ<input name="installation_completed_date" type="date" value="${esc(data.installation_completed_date)}"></label><label>วันที่ส่งมอบงาน<input name="handover_date" type="date" value="${esc(data.handover_date)}"></label><label class="checkbox-field"><input name="balance_paid" type="checkbox" ${data.balance_paid?'checked':''}> รับชำระส่วนที่เหลือ 50% แล้ว</label><label>วันที่รับชำระส่วนที่เหลือ<input name="balance_paid_at" type="date" value="${esc(data.balance_paid_at)}"></label></div></section><section class="lifecycle-section"><h3>4. ขออนุญาตการไฟฟ้า</h3><div class="field-grid"><label>สถานะ<select name="utility_permit_status"><option value="not_started" ${data.utility_permit_status==='not_started'?'selected':''}>ยังไม่เริ่ม</option><option value="submitted" ${data.utility_permit_status==='submitted'?'selected':''}>ยื่นแล้ว</option><option value="approved" ${data.utility_permit_status==='approved'?'selected':''}>อนุมัติแล้ว</option><option value="rejected" ${data.utility_permit_status==='rejected'?'selected':''}>ส่งกลับแก้ไข</option></select></label><label>วันที่ยื่นคำขอ<input name="utility_permit_submitted_at" type="date" value="${esc(data.utility_permit_submitted_at)}"></label><label>วันที่อนุมัติ<input name="utility_permit_approved_at" type="date" value="${esc(data.utility_permit_approved_at)}"></label></div></section><section class="lifecycle-section"><h3>5. รายงานประหยัดไฟเดือนแรก</h3><div class="field-grid"><label>ตั้งแต่วันที่<input name="monthly_period_start" type="date" value="${esc(report.period_start)}"></label><label>ถึงวันที่<input name="monthly_period_end" type="date" value="${esc(report.period_end)}"></label><label>ผลิตไฟได้ (kWh)<input name="monthly_energy_generated_kwh" type="number" min="0" step="any" value="${esc(report.energy_generated_kwh??'')}"></label><label>ค่าไฟก่อนติดตั้ง (บาท)<input name="monthly_bill_before" type="number" min="0" step="0.01" value="${esc(report.bill_before??'')}"></label><label>ค่าไฟหลังติดตั้ง (บาท)<input name="monthly_bill_after" type="number" min="0" step="0.01" value="${esc(report.bill_after??'')}"></label><label>ยอดประหยัด (บาท)<input name="monthly_saving_amount" type="number" min="0" step="0.01" value="${esc(report.saving_amount??'')}"></label></div></section><section class="lifecycle-section"><h3>6. รับประกัน 3 ปีและบริการรายปี</h3><label>เริ่มรับประกันวันที่<input name="warranty_start_date" type="date" value="${esc(data.warranty_start_date||data.installation_completed_date)}"></label><p class="small muted">สิ้นสุดรับประกันโดยประมาณ: <b id="lifecycleWarrantyEnd">${esc(lifecycleDateAfter(data.warranty_start_date||data.installation_completed_date,3)||'ยังไม่ระบุวันที่ติดตั้งเสร็จ')}</b></p><div class="table-wrap"><table class="lifecycle-table"><thead><tr><th>ปี</th><th>ช่วงรายงาน</th><th>ผลิตไฟ (kWh)</th><th>ค่าไฟก่อน</th><th>ค่าไฟหลัง</th><th>ยอดประหยัด</th></tr></thead><tbody>${annualReports.map(item=>`<tr data-annual-year="${item.year}"><td>ปี ${item.year}</td><td><input data-report-field="period_start" type="date" value="${esc(item.period_start)}"><input data-report-field="period_end" type="date" value="${esc(item.period_end)}"></td><td><input data-report-field="energy_generated_kwh" type="number" min="0" step="any" value="${esc(item.energy_generated_kwh??'')}"></td><td><input data-report-field="bill_before" type="number" min="0" step="0.01" value="${esc(item.bill_before??'')}"></td><td><input data-report-field="bill_after" type="number" min="0" step="0.01" value="${esc(item.bill_after??'')}"></td><td><input data-report-field="saving_amount" type="number" min="0" step="0.01" value="${esc(item.saving_amount??'')}"></td></tr>`).join('')}</tbody></table></div><h4>กำหนดการล้างแผงปีละครั้ง</h4><div class="table-wrap"><table class="lifecycle-table"><thead><tr><th>ปี</th><th>วันนัดล้างแผง</th><th>ดำเนินการแล้ว</th><th>วันที่ทำจริง</th></tr></thead><tbody>${cleanings.map(item=>`<tr data-cleaning-year="${item.year}"><td>ปี ${item.year}</td><td><input data-cleaning-date type="date" value="${esc(item.scheduled_date)}"></td><td><input data-cleaning-completed type="checkbox" ${item.completed?'checked':''} aria-label="ล้างแผงปีที่ ${item.year} เสร็จแล้ว"></td><td><input data-cleaning-completed-date type="date" value="${esc(item.completed_date||'')}"></td></tr>`).join('')}</tbody></table></div></section><div class="form-actions"><button class="btn primary" type="submit">บันทึกงานลูกค้าและกำหนดการ</button></div></form></div>`;
}
function lifecycleEquipmentRow(item={}){
 return `<div class="lifecycle-equipment-row"><input data-equipment-name maxlength="200" placeholder="ชื่ออุปกรณ์ เช่น แผง/อินเวอร์เตอร์/สายไฟ" value="${esc(item.name||'')}"><input data-equipment-quantity type="number" min="0" step="any" aria-label="จำนวน" placeholder="จำนวน" value="${esc(item.quantity??1)}"><input data-equipment-unit maxlength="40" aria-label="หน่วย" placeholder="หน่วย" value="${esc(item.unit||'ชิ้น')}"><input data-equipment-price type="number" min="0" step="0.01" aria-label="ราคาต่อหน่วย" placeholder="ราคาต่อหน่วย" value="${esc(item.unit_price??'')}"><button type="button" class="btn danger remove-lifecycle-equipment" aria-label="ลบอุปกรณ์">ลบ</button></div>`;
}
function equipmentCutSheet(items=[],editable=true,assignee=''){
 const title=assignee==='contractor'?'ตัดสต็อกผู้รับเหมา':assignee==='installer'?'ตัดสต็อกผู้ติดตั้ง':'ใบตัดสต็อกอุปกรณ์';
 const exportKind=assignee?`cut-sheet-${assignee}`:'cut-sheet';
 const saved=new Map(items.map(item=>[item.id,item]));
 const renderRow=(item,hasSize,custom=false)=>{
  const value=saved.get(item.id)||{};
  return `<div class="cut-sheet-row ${hasSize?'with-size':''} ${custom?'cut-sheet-custom-row':''}" data-cut-item="${esc(item.id)}" ${custom?'data-cut-custom="true"':''}>${custom?`<input type="text" data-cut-label maxlength="200" aria-label="ชื่อรายการ" placeholder="ระบุรายการ" value="${esc(value.label||'')}" ${editable?'':'disabled'}>`:`<span class="cut-sheet-name">${esc(item.label)}</span>`}${hasSize?`<input type="text" data-cut-size maxlength="120" aria-label="${esc(item.label||'รายการ')} ขนาด" placeholder="ขนาด" value="${esc(value.size||'')}" ${editable?'':'disabled'}>`:''}<input type="number" data-cut-quantity min="0" max="1000000" step="any" aria-label="${esc(item.label||'รายการ')} จำนวน" placeholder="จำนวน" value="${esc(value.quantity??'')}" ${editable?'':'disabled'}>${editable&&custom?'<button type="button" class="btn danger remove-cut-sheet-item" aria-label="ลบรายการ">ลบ</button>':''}</div>`;
 };
 const renderColumn=(column,hasSize)=>{
  const side=hasSize?'left':'right',customItems=items.filter(item=>item.custom&&item.side===side);
  return `<div class="cut-sheet-column" data-cut-side="${side}"><h4>${hasSize?'รายการ':'รายการอุปกรณ์เสริม'}</h4><div class="cut-sheet-row cut-sheet-header ${hasSize?'with-size':''}"><span>รายการ</span>${hasSize?'<span>ขนาด</span>':''}<span>จำนวน</span></div>${column.map(item=>renderRow(item,hasSize)).join('')}${customItems.map(item=>renderRow(item,hasSize,true)).join('')}${editable?`<button type="button" class="btn secondary add-cut-sheet-item" data-cut-add="${side}">＋ เพิ่มรายการ</button>`:''}</div>`;
 };
 return `<section class="panel equipment-cut-sheet"><div class="panel-head"><div><h3>${title}</h3></div><button type="button" class="btn secondary export-project-pdf" data-export-pdf="${exportKind}">สร้าง PDF</button></div><form id="equipmentCutSheetForm"><div class="cut-sheet-columns">${renderColumn(equipmentCutSheetColumns[0],true)}${renderColumn(equipmentCutSheetColumns[1],false)}</div>${editable?`<div class="form-actions"><button class="btn primary" type="submit">บันทึก${assignee?'ตัดสต็อก':'ใบตัดสต็อก'}</button></div>`:'<p class="small muted">โครงการนี้ปิดการแก้ไขแล้ว แสดงข้อมูลที่บันทึกไว้เท่านั้น</p>'}</form></section>`;
}
function projectBoq(items=[],editable=true,activeSection='installer'){
 const sections=[
  {id:'installer',title:'ส่วนที่ 1 ผู้ติดตั้ง'},
  {id:'contractor',title:'ส่วนที่ 2 ผู้รับเหมา'}
 ];
 const sectionPages=sections.map(section=>{
  const sectionItems=items.filter(item=>(item.assigned_to||(item.category==='ก่อสร้าง'?'contractor':'installer'))===section.id);
  const rows=sectionItems.map((item,index)=>boqRow(item,index+1,editable,section.id)).join('');
  return `<section class="boq-section-page" data-boq-section-page="${section.id}" ${activeSection!==section.id?'hidden':''}><div class="boq-section-head"><h4>${section.title}</h4>${editable?`<button type="button" class="btn secondary add-boq-item" data-add-boq-section="${section.id}">＋ เพิ่มรายการในส่วนนี้</button>`:''}</div><div class="table-wrap boq-table-wrap"><table class="boq-table"><thead><tr><th>ลำดับ</th><th>หมวดหมู่</th><th>รายการวัสดุ/อุปกรณ์</th><th>จำนวน</th><th>หน่วย</th><th>หมายเหตุ</th>${editable?'<th></th>':''}</tr></thead><tbody data-boq-body="${section.id}">${rows}</tbody></table></div></section>`;
 }).join('');
 return `<section class="panel project-boq"><div class="panel-head"><div><h3>BOQ วัสดุและอุปกรณ์</h3><p class="small muted">เลือกส่วนงานจากเมนูย่อย BOQ ทางด้านซ้าย</p><p class="small muted">ไฟล์ PDF จะใช้ข้อมูล BOQ ที่บันทึกล่าสุด</p></div><button type="button" class="btn secondary export-project-pdf" data-export-pdf="boq">สร้างไฟล์ PDF</button></div><form id="projectBoqForm">${sectionPages}${editable?'<div class="form-actions"><button class="btn primary" type="submit">บันทึก BOQ</button></div>':'<p class="small muted">โครงการนี้ปิดการแก้ไขแล้ว แสดงข้อมูลที่บันทึกไว้เท่านั้น</p>'}</form></section>`;
}
function boqRow(item={},number=1,editable=true,sectionId='installer'){
 const custom=item.id?.startsWith('custom_');
 const field=(key,label,type='text')=>{
  const value=String(item[key]??'');
  const inputAllowed=editable&&(custom||key==='quantity'||key==='unit'||key==='note');
  if(!inputAllowed)return `<span data-boq-field="${key}">${esc(value||'—')}</span>`;
  const length=key==='category'?100:key==='item'?250:key==='unit'?40:1000;
  return `<input data-boq-field="${key}" type="${type}" ${type==='number'?'min="0" max="1000000" step="any"':`maxlength="${length}"`} aria-label="${label}" placeholder="${label}" value="${esc(value)}">`;
 };
 return `<tr data-boq-id="${esc(item.id||'')}" data-boq-section="${sectionId}" ${custom?'data-boq-custom="true"':''}><td class="boq-number">${number}</td><td>${field('category','หมวดหมู่')}</td><td>${field('item','รายการวัสดุ/อุปกรณ์')}</td><td>${field('quantity','จำนวน','number')}</td><td>${field('unit','หน่วย')}</td><td>${field('note','หมายเหตุ')}</td>${editable?'<td><button type="button" class="btn danger remove-boq-item" aria-label="ลบรายการ">ลบ</button></td>':''}</tr>`;
}
function surveySection(survey,editable,project){
 const item=(label,side='left',value='')=>({label,side,value,checked:false});
 const defaults=[
  {title:'1 สำรวจหลังคา / พื้นที่ติดตั้ง',items:[item('ประเภทหลังคา','left',survey?.roof_type),item('พื้นที่หลังคาโดยประมาณ','left',survey?.site_area),item('ความสูงอาคาร'),item('ความลาดเอียงหลังคา (°)'),item('สภาพหลังคา','left',survey?.roof_condition),item('ระยะห่างแป'),item('ตั้งนั่งร้าน (ระบุจำนวนชั้น)','right'),item('มีบันได','right'),item('รถกระเช้า','right'),item('เครน','right'),item('Note','right')]},
  {title:'2 ระบบไฟฟ้า',items:[item('ขนาด Main Breaker'),item('ระบบไฟฟ้า (1 Phase / 3 Phase)','left',survey?.electrical_connection),item('ต้องการ Breaker เพิ่ม (ระบุขนาด)','right'),item('Note','right')]},
  {title:'3 จุดติดตั้ง Inverter',items:[item('ตำแหน่งติดตั้ง (Indoor / Outdoor)','left',survey?.inverter_location),item('ระยะเดินสาย DC','left',survey?.cable_route),item('ระยะเดินสาย AC'),item('โครงสร้างสำหรับติดตั้ง','right'),item('หลังคากันแดด/ฝน','right'),item('Note','right')]},
  {title:'4 ระบบ Grounding',items:[item('Grounding System (มี / ไม่มี)'),item('Ground Resistance'),item('เพิ่ม Grounding','right'),item('Note','right')]},
  {title:'5 Communication / Monitoring',items:[item('Wi-Fi (มี / ไม่มี)'),item('Gateway','right'),item('Smart Meter','right'),item('CT','right'),item('Power Sensor','right'),item('Note','right')]},
  {title:'6 Battery / ESS',items:[item('ตำแหน่งติดตั้ง (Indoor / Outdoor)'),item('ระยะจาก Inverter'),item('ระยะจาก MDB'),item('Battery IP65','right'),item('Note','right')]},
  {title:'7 งานประกอบอื่น ๆ (ความต้องการเจ้าของบ้านเพิ่มเติม)',items:[item('บันได','right'),item('กันนก','right'),item('ท่อน้ำ','right'),item('ราวกันตก','right'),item('Walkway','right'),item('Note','right')]},
 ];
 const saved=survey?.survey_sections;
 let sections=Array.isArray(saved)?saved:null;
 if(typeof saved==='string'){try{sections=JSON.parse(saved)}catch{sections=null}}
 const defaultSections=()=>defaults.map(section=>({title:section.title,items:section.items}));
 if(!Array.isArray(sections)||!sections.length)sections=defaultSections();
 else if(sections.some(section=>section.title==='Survey Form (ส่งข้อมูลใน Share Drive)'||section.title==='ข้อมูลพื้นที่หน้างาน')){
  const previousTitles=new Set(['Survey Form (ส่งข้อมูลใน Share Drive)','ข้อมูลพื้นที่หน้างาน','การวางแผง','จุดติดตั้ง Inverter (Inverter Panel)','ระยะสาย DC','MDB','ระยะสาย AC','ภาพร่างหน้างาน','ความเห็นผู้สำรวจเพิ่มเติม','ความต้องการเจ้าของบ้านเพิ่มเติม']);
  const previous=sections.filter(section=>previousTitles.has(section.title)).map(section=>({title:`ข้อมูลเดิม: ${section.title}`,items:(Array.isArray(section.items)?section.items:[]).filter(item=>item.label&&(item.checked||item.value)).map(item=>({label:item.label,checked:Boolean(item.checked),value:item.value||''}))})).filter(section=>section.items.length);
  sections=[...defaultSections(),...sections.filter(section=>!previousTitles.has(section.title)),...previous];
 }
 const defaultSideByTitle=new Map(defaults.map(section=>[section.title,new Map(section.items.map(entry=>[entry.label,entry.side]))]));
 sections=sections.map(section=>({
  ...section,
  items:(Array.isArray(section.items)?section.items:[]).map(entry=>({
   ...entry,
   id:entry.id||crypto.randomUUID(),
   photos:(survey?.photos||[]).filter(photo=>photo.section_key==='subitem'&&photo.item_id===entry.id),
   side:entry.side==='left'||entry.side==='right'?entry.side:defaultSideByTitle.get(section.title)?.get(entry.label)||'left'
  }))
 }));
 const photoSections=[
  ['pv_layout','PV Layout'],
  ['inverter_panel','Inverter Panel'],
  ['route_line','Route line']
 ];
 const photos=survey?.photos||[];
 const surveyMeta=[project.system_capacity_kwp?`ขนาดระบบ ${esc(project.system_capacity_kwp)} kWp`:'',survey?.surveyed_at?`วันที่สำรวจ ${esc(new Date(survey.surveyed_at).toLocaleDateString('th-TH'))}`:''].filter(Boolean).join(' · ');
 const photoContents=photoSections.map(([key,title])=>{
  const savedPhotos=photos.filter(photo=>photo.section_key===key);
  const isEditing=editable&&(!savedPhotos.length);
  return `<section class="survey-photo-section" data-photo-section="${key}" data-editing="${isEditing?'true':'false'}"><div class="survey-photo-head"><h4>${title}</h4>${editable?`<button type="button" class="btn secondary survey-photo-edit" ${isEditing?'hidden':''}>แก้ไข</button>`:''}</div><div class="survey-photo-list">${savedPhotos.map(photo=>surveyPhotoCard(photo,false)).join('')}</div>${editable?`<div class="survey-photo-editor" ${isEditing?'':'hidden'}><label class="survey-photo-picker">เพิ่มรูปภาพ<input type="file" class="survey-photo-files" accept="image/jpeg,image/png,image/webp" multiple></label><div class="survey-photo-preview"></div><div class="form-actions"><button type="button" class="btn ghost survey-photo-cancel" ${savedPhotos.length?'':'hidden'}>ยกเลิก</button><button type="button" class="btn primary survey-photo-save">บันทึก ${title}</button></div></div>`:''}</section>`;
 }).join('');
 const contents=sections.map(section=>{
  const sectionItems=Array.isArray(section.items)?section.items:[];
  const detailOnly=section.title?.startsWith('7 งานประกอบอื่น ๆ');
  const leftItems=sectionItems.filter(entry=>entry.side!=='right');
  const rightItems=sectionItems.filter(entry=>entry.side==='right');
  if(detailOnly){
   return `<section class="survey-section survey-section-detail-only"><div class="survey-side survey-side-left"><h4>${esc(section.title||'หัวข้อ')}</h4><div class="survey-subitems">${sectionItems.map((entry,index)=>surveySubitem(entry,editable,'left',index+1,true)).join('')}</div>${editable?'<button type="button" class="btn secondary add-survey-item">＋ เพิ่มหัวข้อย่อย</button>':''}</div></section>`;
  }
  return `<section class="survey-section"><div class="survey-side survey-side-left"><h4>${esc(section.title||'หัวข้อ')}</h4><div class="survey-subitems">${leftItems.map((entry,index)=>surveySubitem(entry,editable,'left',index+1)).join('')}</div>${editable?'<button type="button" class="btn secondary add-survey-item">＋ เพิ่มหัวข้อย่อย</button>':''}</div><div class="survey-side survey-side-right"><h4>Note :</h4><div class="survey-subitems">${rightItems.map((entry,index)=>surveySubitem(entry,editable,'right',index+1)).join('')}</div>${editable?'<button type="button" class="btn secondary add-survey-item">＋ เพิ่มหัวข้อย่อย</button>':''}</div></section>`;
 }).join('');
 return `<section class="panel"><div class="panel-head"><div><h3>ตรวจพื้นที่หน้างาน</h3><p class="small muted">แบบสำรวจความเหมาะสมสำหรับการติดตั้งระบบ Solar PV</p>${surveyMeta?`<p class="small muted">${surveyMeta}</p>`:''}</div><div class="card-actions">${survey?.surveyor_name?'<span class="tag pass">ผู้สำรวจ: '+esc(survey.surveyor_name)+'</span>':'<span class="tag pending">ยังไม่ได้สำรวจ</span>'}<button type="button" class="btn secondary export-project-pdf" data-export-pdf="site-survey">สร้าง PDF</button>${editable?'<button class="btn primary" type="submit" form="siteSurveyForm">บันทึกแบบสำรวจ</button>':''}</div></div><form id="siteSurveyForm"><section class="survey-photo-group"><h3>ภาพหน้างาน</h3>${photoContents}</section>${contents}<div class="form-actions">${editable?'<button class="btn primary">บันทึกแบบสำรวจ</button>':''}</div></form></section>`;
}
function surveySubitem(item,editable,side=item.side==='right'?'right':'left',number=1,detailOnly=false){
 const label=esc(item.label||'');
 const isNote=label.toLowerCase()==='note';
 const valueField=editable?`<textarea data-survey-value rows="1" placeholder="${isNote&&!detailOnly?'บันทึกหมายเหตุ':'ระบุรายละเอียด'}" aria-label="${detailOnly?'ระบุรายละเอียด':label}" ${editable?'':'disabled'}>${esc(item.value||'')}</textarea>`:`<div class="survey-subitem-value">${esc(item.value||'—')}</div>`;
 const checkbox=!detailOnly&&side==='right'&&!isNote?`<input type="checkbox" data-survey-checked ${item.checked?'checked':''} ${editable?'':'disabled'}>`:'';
 const labelField=detailOnly?(editable?`<input type="hidden" data-survey-label value="${label||`รายละเอียด ${number}`}">`:'' ):editable?`<input type="text" data-survey-label value="${label}" placeholder="ชื่อหัวข้อย่อย" aria-label="ชื่อหัวข้อย่อย" ${editable?'':'disabled'}>`:`<span class="survey-subitem-label">${label==='Note'?'':label}</span>`;
 const itemId=item.id||crypto.randomUUID();
 const savedPhotos=item.photos||[];
 const photoControl=editable?`<div class="survey-item-photo-control" data-item-photo-id="${esc(itemId)}" data-deleted-photo-ids="[]">${savedPhotos.length?`<div class="survey-item-photo-list">${savedPhotos.map(photo=>surveyPhotoCard(photo,false)).join('')}</div>`:''}<button type="button" class="btn secondary survey-item-photo-open">${savedPhotos.length?`จัดการรูปภาพ (${savedPhotos.length})`:'＋ ใส่รูป'}</button><div class="survey-item-photo-editor" hidden><label class="survey-item-photo-picker">เลือกรูปภาพ<input type="file" class="survey-item-photo-files" accept="image/jpeg,image/png,image/webp" multiple></label><div class="survey-item-photo-preview"></div><div class="survey-item-photo-actions"><button type="button" class="btn ghost survey-item-photo-cancel">ยกเลิก</button><button type="button" class="btn primary survey-item-photo-save">บันทึกรูป</button></div></div></div>`:'';
 return `<div class="survey-subitem ${editable?'survey-subitem-editable':''} ${detailOnly?'survey-subitem-detail-only':''} ${side==='right'?'survey-subitem-option':''} ${isNote?'survey-subitem-note':''}" data-survey-item-id="${esc(itemId)}" data-survey-side="${side}">${checkbox?`<label class="survey-subitem-check">${checkbox}</label>`:''}<span class="survey-subitem-number">${number}.</span>${labelField}${valueField}${photoControl}${editable?'<button type="button" class="btn danger remove-survey-item" aria-label="ลบหัวข้อย่อย">ลบ</button>':''}</div>`;
}
function surveyPhotoCard(photo,removable=false){
 return `<figure class="survey-photo-card" data-photo-id="${esc(photo.id)}"><a target="_blank" rel="noopener noreferrer"><img alt="${esc(photo.original_name||'ภาพสำรวจหน้างาน')}"></a>${removable?'<button type="button" class="btn danger survey-photo-remove">นำออก</button>':''}</figure>`;
}
function wireWorkStages(projectId,lifecycle={}){
 const survey=$('#surveyStage'),boq=$('#boqStage'),installation=$('#installationStage'),cutSheet=$('#cutSheetStage'),lifecyclePanel=$('#lifecycleStage');
 const select=stage=>{currentWorkStage=stage;survey.hidden=stage!=='survey';if(boq)boq.hidden=stage!=='boq';installation.hidden=stage!=='installation';cutSheet.hidden=stage!=='cut-sheet';if(lifecyclePanel)lifecyclePanel.hidden=stage!=='lifecycle';$$('[data-work-stage]').forEach(button=>{button.classList.toggle('primary',button.dataset.workStage===stage);button.classList.toggle('secondary',button.dataset.workStage!==stage)})};
 $$('[data-work-stage]').forEach(button=>button.onclick=()=>select(button.dataset.workStage));select(currentWorkStage);
 $$('.export-project-pdf').forEach(button=>button.onclick=()=>downloadProjectPdf(projectId,button.dataset.exportPdf,button));
 if($('#lifecycleForm'))wireLifecycleForm(projectId);
 const form=$('#siteSurveyForm');
 const cutSheetForm=$('#equipmentCutSheetForm');
 const boqForm=$('#projectBoqForm');
 boqForm?.addEventListener('click',event=>{
  const addButton=event.target.closest('[data-add-boq-section]');
  if(addButton){
   const sectionId=addButton.dataset.addBoqSection,body=boqForm.querySelector(`[data-boq-body="${sectionId}"]`),id=`custom_${crypto.randomUUID()}`;
   body.insertAdjacentHTML('beforeend',boqRow({id,assigned_to:sectionId,category:'',item:'',quantity:'',unit:'',note:''},body.rows.length+1,true,sectionId));
   body.lastElementChild.querySelector('[data-boq-field="category"]')?.focus();
   return;
  }
  const removeButton=event.target.closest('.remove-boq-item');
  if(removeButton){
   const body=removeButton.closest('tbody');
   removeButton.closest('tr').remove();
   body.querySelectorAll('tr').forEach((row,index)=>row.querySelector('.boq-number').textContent=index+1);
  }
 });
 boqForm?.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('[type="submit"]'),scrollY=window.scrollY;
  const readField=(row,key)=>{
   const field=row.querySelector(`[data-boq-field="${key}"]`);
   if(!field)return '';
   return field instanceof HTMLInputElement?field.value.trim():field.textContent.trim()==='—'?'':field.textContent.trim();
  };
  const items=[...form.querySelectorAll('tbody tr')].map(row=>({
   id:row.dataset.boqId,
   assigned_to:row.dataset.boqSection,
   category:readField(row,'category'),
   item:readField(row,'item'),
   quantity:readField(row,'quantity'),
   unit:readField(row,'unit'),
   note:readField(row,'note')
  }));
  button.disabled=true;
  try{
   await api(`/projects/${projectId}/boq`,{method:'PUT',body:JSON.stringify({items})});
   showNotice('บันทึก BOQ แล้ว',false,false);
   await openProject(projectId,currentProjectReturnPage,`boq-${currentBoqSection}-projects`);
   window.scrollTo({top:scrollY,behavior:'auto'});
  }catch(error){button.disabled=false;showNotice(error.message,true,false)}
 });
 cutSheetForm?.addEventListener('click',event=>{
  const addButton=event.target.closest('.add-cut-sheet-item');
  if(addButton){
   const side=addButton.dataset.cutAdd,column=addButton.closest('.cut-sheet-column'),id=`custom_${crypto.randomUUID()}`,row=document.createElement('div'),hasSize=side==='left';
   row.innerHTML=`<div class="cut-sheet-row cut-sheet-custom-row ${hasSize?'with-size':''}" data-cut-item="${id}" data-cut-custom="true"><input type="text" data-cut-label maxlength="200" aria-label="ชื่อรายการ" placeholder="ระบุรายการ">${hasSize?'<input type="text" data-cut-size maxlength="120" aria-label="ขนาดรายการ" placeholder="ขนาด">':''}<input type="number" data-cut-quantity min="0" max="1000000" step="any" aria-label="จำนวนรายการ" placeholder="จำนวน"><button type="button" class="btn danger remove-cut-sheet-item" aria-label="ลบรายการ">ลบ</button></div>`;
   column.insertBefore(row.firstElementChild,addButton);
   column.querySelector('[data-cut-label]')?.focus();
   return;
  }
  const removeButton=event.target.closest('.remove-cut-sheet-item');
  if(removeButton)removeButton.closest('[data-cut-item]')?.remove();
 });
 $('#equipmentCutSheetForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const cutSheetForm=event.currentTarget,button=cutSheetForm.querySelector('[type="submit"]'),scrollY=window.scrollY;
  const items=[...cutSheetForm.querySelectorAll('[data-cut-item]')].map(row=>({
   id:row.dataset.cutItem,
   ...(row.dataset.cutCustom?{custom:true,side:row.closest('[data-cut-side]').dataset.cutSide,label:row.querySelector('[data-cut-label]')?.value.trim()||''}:{}),
   size:row.querySelector('[data-cut-size]')?.value.trim()||'',
   quantity:row.querySelector('[data-cut-quantity]')?.value.trim()||''
  }));
  button.disabled=true;
  try{
   const cutSheetPath=currentCutSheetAssignee?`/projects/${projectId}/equipment-cut-sheet/${currentCutSheetAssignee}`:`/projects/${projectId}/equipment-cut-sheet`;
   await api(cutSheetPath,{method:'PUT',body:JSON.stringify({items})});
   showNotice(currentCutSheetAssignee?`บันทึกตัดสต็อก${currentCutSheetAssignee==='contractor'?'ผู้รับเหมา':'ผู้ติดตั้ง'}แล้ว`:'บันทึกใบตัดสต็อกอุปกรณ์แล้ว',false,false);
   await openProject(projectId,currentProjectReturnPage,'cut-sheet-projects',currentCutSheetAssignee);
   window.scrollTo({top:scrollY,behavior:'auto'});
  }catch(error){button.disabled=false;showNotice(error.message,true,false)}
 });
 form?.querySelectorAll('.survey-photo-card[data-photo-id]').forEach(async card=>{
  try{
   const response=await api('/site-survey-photos/'+encodeURIComponent(card.dataset.photoId)+'/content');
   const objectUrl=URL.createObjectURL(await response.blob());
   if(!card.isConnected){URL.revokeObjectURL(objectUrl);return}
   card.querySelector('img').src=objectUrl;card.querySelector('a').href=objectUrl;
  }catch(error){if(card.isConnected)card.querySelector('img').alt='โหลดรูปสำรวจไม่สำเร็จ: '+error.message}
 });
 form?.addEventListener('click',event=>{
  const addButton=event.target.closest('.add-survey-item');
  if(addButton){const detailOnly=Boolean(addButton.closest('.survey-section-detail-only')),number=addButton.previousElementSibling.querySelectorAll('.survey-subitem').length+1;addButton.previousElementSibling.insertAdjacentHTML('beforeend',surveySubitem({id:crypto.randomUUID(),label:detailOnly?`รายละเอียด ${number}`:'',value:'',checked:false},true,addButton.closest('.survey-side').classList.contains('survey-side-right')?'right':'left',number,detailOnly));return}
  const removeButton=event.target.closest('.remove-survey-item');
  if(removeButton){const row=removeButton.closest('.survey-subitem');if(row.querySelectorAll('.survey-item-photo-list .survey-photo-card').length){showNotice('บันทึกแบบสำรวจก่อน รูปของหัวข้อนี้จะถูกลบตามไปด้วย',true);return}row.remove();renumberSurveySubitems(form);return}
  const itemPhotoOpen=event.target.closest('.survey-item-photo-open');
  if(itemPhotoOpen){const control=itemPhotoOpen.closest('.survey-item-photo-control');control.querySelector('.survey-item-photo-editor').hidden=false;control.querySelectorAll('.survey-item-photo-list .survey-photo-card').forEach(card=>card.insertAdjacentHTML('beforeend','<button type="button" class="btn danger survey-item-photo-remove">นำออก</button>'));itemPhotoOpen.hidden=true;return}
  const itemPhotoRemove=event.target.closest('.survey-item-photo-remove');
  if(itemPhotoRemove){deleteSurveyItemPhoto(itemPhotoRemove.closest('.survey-item-photo-control'),itemPhotoRemove.closest('.survey-photo-card'),projectId);return}
  const itemPhotoCancel=event.target.closest('.survey-item-photo-cancel');
  if(itemPhotoCancel){const control=itemPhotoCancel.closest('.survey-item-photo-control');control.querySelectorAll('.survey-item-photo-preview img').forEach(image=>{if(image.src.startsWith('blob:'))URL.revokeObjectURL(image.src)});control.querySelector('.survey-item-photo-preview').innerHTML='';control.querySelector('.survey-item-photo-files').value='';control.querySelectorAll('.survey-item-photo-list .survey-photo-card').forEach(card=>{card.hidden=false;card.querySelector('.survey-item-photo-remove')?.remove()});control.dataset.deletedPhotoIds='[]';control.querySelector('.survey-item-photo-editor').hidden=true;control.querySelector('.survey-item-photo-open').hidden=false;return}
  const itemPhotoSave=event.target.closest('.survey-item-photo-save');
  if(itemPhotoSave){saveSurveyItemPhotos(itemPhotoSave.closest('.survey-item-photo-control'),projectId);return}
  const itemPhotoPreviewRemove=event.target.closest('.survey-item-preview-remove');
  if(itemPhotoPreviewRemove){const card=itemPhotoPreviewRemove.closest('.survey-photo-card'),image=card.querySelector('img');if(image.src.startsWith('blob:'))URL.revokeObjectURL(image.src);card.remove();return}
  const editButton=event.target.closest('.survey-photo-edit');
  if(editButton){const section=editButton.closest('.survey-photo-section');section.dataset.editing='true';section.dataset.deletedPhotoIds='[]';section.querySelector('.survey-photo-editor').hidden=false;section.querySelector('.survey-photo-cancel').hidden=false;section.querySelectorAll('.survey-photo-card').forEach(card=>card.insertAdjacentHTML('beforeend','<button type="button" class="btn danger survey-photo-remove">นำออก</button>'));return}
  const removePhoto=event.target.closest('.survey-photo-remove');
  if(removePhoto){const card=removePhoto.closest('.survey-photo-card'),section=card.closest('.survey-photo-section');if(card.dataset.photoId){const deleted=JSON.parse(section.dataset.deletedPhotoIds||'[]');deleted.push(card.dataset.photoId);section.dataset.deletedPhotoIds=JSON.stringify(deleted)}else{const image=card.querySelector('img');if(image?.src.startsWith('blob:'))URL.revokeObjectURL(image.src)}card.remove();return}
  const cancelButton=event.target.closest('.survey-photo-cancel');
  if(cancelButton){openProject(projectId);return}
  const savePhotoButton=event.target.closest('.survey-photo-save');
  if(savePhotoButton)saveSurveyPhotos(savePhotoButton.closest('.survey-photo-section'),projectId);
 });
 form?.addEventListener('change',event=>{
  if(event.target.matches('.survey-item-photo-files')){
   const control=event.target.closest('.survey-item-photo-control'),preview=control.querySelector('.survey-item-photo-preview');
   if(event.target.files.length>8){event.target.value='';preview.innerHTML='';showNotice('เพิ่มรูปได้ไม่เกิน 8 รูปต่อครั้ง',true);return}
   preview.innerHTML='';
   [...event.target.files].forEach(file=>{const url=URL.createObjectURL(file);preview.insertAdjacentHTML('beforeend',surveyPhotoCard({id:'',original_name:file.name},true));const card=preview.lastElementChild,img=card.querySelector('img');img.src=url;card.querySelector('a').href=url;card.querySelector('.survey-photo-remove').classList.add('survey-item-preview-remove');});
   return;
  }
  if(!event.target.matches('.survey-photo-files'))return;
  const section=event.target.closest('.survey-photo-section'),preview=section.querySelector('.survey-photo-preview');
   if(event.target.files.length>8){event.target.value='';preview.innerHTML='';showNotice('เพิ่มรูปได้ไม่เกิน 8 รูปต่อครั้ง',true);return}
   preview.innerHTML='';
  [...event.target.files].forEach(file=>{const url=URL.createObjectURL(file);preview.insertAdjacentHTML('beforeend',surveyPhotoCard({id:'',url,original_name:file.name},true))});
 });
 form?.addEventListener('submit',async event=>{
  event.preventDefault();
  const surveySections=[...event.currentTarget.querySelectorAll('.survey-section')].map(section=>({
   title:section.querySelector('h4').textContent,
   items:[...section.querySelectorAll('.survey-subitem')].map(item=>({
    id:item.dataset.surveyItemId,
    label:item.querySelector('[data-survey-label]')?.value.trim()||item.querySelector('.survey-subitem-label')?.textContent.trim()||'',
    side:item.dataset.surveySide,
    checked:Boolean(item.querySelector('[data-survey-checked]')?.checked),
    value:item.querySelector('[data-survey-value]')?.value.trim()||''
   }))
  }));
  try{await api('/projects/'+projectId+'/survey',{method:'PUT',body:JSON.stringify({survey_sections:surveySections})});showNotice('บันทึกแบบสำรวจหน้างานแล้ว');await openProject(projectId)}catch(error){showNotice(error.message,true)}
 });
}
function wireLifecycleForm(projectId){
 const form=$('#lifecycleForm'),rows=$('#lifecycleEquipmentRows');
 const updatePaymentSummary=()=>{
  const amount=Number(form.elements.quote_total.value);
  $('#lifecyclePaymentSummary').textContent=amount>0?`ยอดเสนอ ${amount.toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})} บาท · มัดจำ 50% ${ (amount/2).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})} บาท · ชำระส่วนที่เหลือ 50% ${(amount/2).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})} บาท`:'กรอกยอดเสนอราคาเพื่อคำนวณยอดมัดจำและยอดชำระส่วนที่เหลือ';
 };
 const updateWarrantyEnd=()=>{
  const start=form.elements.warranty_start_date.value||form.elements.installation_completed_date.value;
  $('#lifecycleWarrantyEnd').textContent=lifecycleDateAfter(start,3)||'ยังไม่ระบุวันที่ติดตั้งเสร็จ';
 };
 form.elements.quote_total.addEventListener('input',updatePaymentSummary);
 form.elements.warranty_start_date.addEventListener('change',updateWarrantyEnd);
 updatePaymentSummary();
 form.elements.installation_completed_date.addEventListener('change',()=>{
  const completedDate=form.elements.installation_completed_date.value;
  if(!form.elements.warranty_start_date.value)form.elements.warranty_start_date.value=completedDate;
  updateWarrantyEnd();
  form.querySelectorAll('[data-cleaning-year]').forEach(row=>{
   const dateInput=row.querySelector('[data-cleaning-date]');
   if(!dateInput.value)dateInput.value=lifecycleDateAfter(completedDate,Number(row.dataset.cleaningYear));
  });
 });
 $('#addLifecycleEquipment').onclick=()=>{
  $('#lifecycleEquipmentEmpty')?.remove();
  rows.insertAdjacentHTML('beforeend',lifecycleEquipmentRow());
  rows.lastElementChild.querySelector('[data-equipment-name]')?.focus();
 };
 rows.addEventListener('click',event=>{
  const button=event.target.closest('.remove-lifecycle-equipment');
  if(!button)return;
  button.closest('.lifecycle-equipment-row').remove();
  if(!rows.querySelector('.lifecycle-equipment-row'))rows.innerHTML='<div class="empty" id="lifecycleEquipmentEmpty">ยังไม่มีรายการ BOQ</div>';
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('[type="submit"]');
  button.disabled=true;
  const readNumber=value=>value===''?null:Number(value);
  const get=name=>form.elements.namedItem(name).value.trim();
  const equipment=[...rows.querySelectorAll('.lifecycle-equipment-row')].map(row=>({
   name:row.querySelector('[data-equipment-name]').value.trim(),
   quantity:readNumber(row.querySelector('[data-equipment-quantity]').value),
   unit:row.querySelector('[data-equipment-unit]').value.trim(),
   unit_price:readNumber(row.querySelector('[data-equipment-price]').value)
  })).filter(item=>item.name);
  const reportHasValues=['period_start','period_end','energy_generated_kwh','bill_before','bill_after','saving_amount'].some(key=>form.elements.namedItem(`monthly_${key}`).value!=='');
  const monthlyReport=reportHasValues?{
   period_start:get('monthly_period_start'),period_end:get('monthly_period_end'),
   energy_generated_kwh:readNumber(get('monthly_energy_generated_kwh')),
   bill_before:readNumber(get('monthly_bill_before')),bill_after:readNumber(get('monthly_bill_after')),
   saving_amount:readNumber(get('monthly_saving_amount'))
  }:null;
  const annualReports=[...form.querySelectorAll('[data-annual-year]')].map(row=>{
   const raw={year:Number(row.dataset.annualYear)};
   row.querySelectorAll('[data-report-field]').forEach(input=>raw[input.dataset.reportField]=input.value);
   if(!Object.entries(raw).some(([key,value])=>key!=='year'&&value!==''))return null;
   const report={...raw};
   for(const key of ['energy_generated_kwh','bill_before','bill_after','saving_amount'])report[key]=readNumber(report[key]);
   return report;
  }).filter(Boolean);
  const cleanings=[...form.querySelectorAll('[data-cleaning-year]')].map(row=>({
   year:Number(row.dataset.cleaningYear),
   scheduled_date:row.querySelector('[data-cleaning-date]').value,
   completed:row.querySelector('[data-cleaning-completed]').checked,
   completed_date:row.querySelector('[data-cleaning-completed-date]').value
  }));
  const payload={
   stage:get('stage'),customer_contact_name:get('customer_contact_name'),customer_phone:get('customer_phone'),
   customer_email:get('customer_email'),utility_account_number:get('utility_account_number'),
   monthly_consumption_kwh:readNumber(get('monthly_consumption_kwh')),survey_summary:get('survey_summary'),
   equipment,quote_total:readNumber(get('quote_total')),quote_valid_until:get('quote_valid_until'),
   quote_accepted_at:get('quote_accepted_at'),deposit_paid:form.elements.deposit_paid.checked,
   deposit_paid_at:get('deposit_paid_at'),installation_scheduled_date:get('installation_scheduled_date'),
   installation_completed_date:get('installation_completed_date'),handover_date:get('handover_date'),
   balance_paid:form.elements.balance_paid.checked,balance_paid_at:get('balance_paid_at'),
   utility_permit_status:get('utility_permit_status'),utility_permit_submitted_at:get('utility_permit_submitted_at'),
   utility_permit_approved_at:get('utility_permit_approved_at'),
   warranty_start_date:get('warranty_start_date')||get('installation_completed_date'),
   monthly_report:monthlyReport,annual_reports:annualReports,cleanings
  };
  try{
   await api(`/projects/${encodeURIComponent(projectId)}/lifecycle`,{method:'PUT',body:JSON.stringify(payload)});
   showNotice('บันทึกข้อมูลวงจรโครงการแล้ว');
   await openProject(projectId);
  }catch(error){showNotice(error.message,true,false)}
  finally{button.disabled=false}
 });
 $$('.lifecycle-document').forEach(button=>button.onclick=()=>downloadLifecycleDocument(projectId,button.dataset.kind,button));
}
async function downloadLifecycleDocument(projectId,kind,button){
 button.disabled=true;
 try{
  const response=await api(`/projects/${encodeURIComponent(projectId)}/lifecycle/documents/${encodeURIComponent(kind)}.pdf`);
  const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`${kind}-${projectId}.pdf`;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(error){showNotice(error.message,true,false)}
 finally{button.disabled=false}
}
async function saveSurveyPhotos(section,projectId){
 const input=section.querySelector('.survey-photo-files'),formData=new FormData();
 [...(input?.files||[])].forEach(file=>formData.append('photos',file));
 const deletedPhotoIds=JSON.parse(section.dataset.deletedPhotoIds||'[]');
 formData.append('deleted_photo_ids',JSON.stringify(deletedPhotoIds));
 const button=section.querySelector('.survey-photo-save');button.disabled=true;
 try{await api(`/projects/${projectId}/survey/photos/${section.dataset.photoSection}`,{method:'POST',body:formData});section.querySelectorAll('.survey-photo-preview img').forEach(image=>{if(image.src.startsWith('blob:'))URL.revokeObjectURL(image.src)});showNotice('บันทึกรูปภาพแล้ว');await openProject(projectId)}
 catch(error){button.disabled=false;showNotice(error.message,true)}
}
async function downloadProjectPdf(projectId,kind,button){
 button.disabled=true;
 try{
  const response=await api(`/projects/${encodeURIComponent(projectId)}/exports/${encodeURIComponent(kind)}.pdf`);
  const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`${kind==='boq'?'BOQ':'รายงาน-'+kind}-${projectId}.pdf`;document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(error){showNotice(error.message,true,false)}
 finally{button.disabled=false}
}
function renumberSurveySubitems(form){
 form.querySelectorAll('.survey-side').forEach(side=>side.querySelectorAll('.survey-subitem-number').forEach((number,index)=>{number.textContent=`${index+1}.`}));
}
function collectSurveyForm(form){
 return [...form.querySelectorAll('.survey-section')].map(section=>({
  title:section.querySelector('.survey-side-left h4').textContent,
  items:[...section.querySelectorAll('.survey-subitem')].filter(row=>row.querySelector('[data-survey-label]')?.value.trim()||row.querySelector('.survey-subitem-label')?.textContent.trim()).map(row=>({
   id:row.dataset.surveyItemId,
   label:row.querySelector('[data-survey-label]')?.value.trim()||row.querySelector('.survey-subitem-label')?.textContent.trim()||'',
   side:row.dataset.surveySide,
   checked:Boolean(row.querySelector('[data-survey-checked]')?.checked),
   value:row.querySelector('[data-survey-value]')?.value.trim()||''
  }))
 }))
}
async function saveSurveyItemPhotos(control,projectId){
 const row=control.closest('.survey-subitem'),label=rowItemLabel(row),itemId=control.dataset.itemPhotoId;
 if(!label){showNotice('กรุณากรอกชื่อหัวข้อย่อยก่อนบันทึกรูป',true);return}
 const fileInput=control.querySelector('.survey-item-photo-files'),deletedIds=JSON.parse(control.dataset.deletedPhotoIds||'[]');
 if(!fileInput.files.length&&!deletedIds.length){showNotice('กรุณาเลือกรูปภาพหรือทำเครื่องหมายรูปที่ต้องการนำออก',true);return}
 const button=control.querySelector('.survey-item-photo-save'),scrollY=window.scrollY,rowTop=row.getBoundingClientRect().top;button.disabled=true;
 try{
  await api(`/projects/${projectId}/survey`,{method:'PUT',body:JSON.stringify({survey_sections:collectSurveyForm($('#siteSurveyForm'))})});
  const formData=new FormData();[...fileInput.files].forEach(file=>formData.append('photos',file));formData.append('deleted_photo_ids',JSON.stringify(deletedIds));
  await api(`/projects/${projectId}/survey/items/${encodeURIComponent(itemId)}/photos`,{method:'POST',body:formData});
  showNotice(deletedIds.length&&!fileInput.files.length?'นำรูปออกแล้ว':'บันทึกรูปภาพหัวข้อย่อยแล้ว',false,false);
  await openProject(projectId);
  const refreshedRow=document.querySelector(`[data-survey-item-id="${CSS.escape(itemId)}"]`);
  if(refreshedRow){window.scrollTo({top:Math.max(0,window.scrollY+refreshedRow.getBoundingClientRect().top-rowTop),behavior:'auto'})}
  else window.scrollTo({top:scrollY,behavior:'auto'});
 }catch(error){button.disabled=false;showNotice(error.message,true,false)}
}
async function deleteSurveyItemPhoto(control,card,projectId){
 const photoId=card.dataset.photoId;
 if(!photoId)return;
 const list=card.parentElement,next=card.nextElementSibling,openButton=control.querySelector('.survey-item-photo-open');
 const image=card.querySelector('img'),objectUrl=image?.src.startsWith('blob:')?image.src:null;
 card.remove();
 const updateButton=()=>{const count=list.querySelectorAll('.survey-photo-card').length;openButton.textContent=count?`จัดการรูปภาพ (${count})`:'＋ ใส่รูป'};
 updateButton();
 const formData=new FormData();formData.append('deleted_photo_ids',JSON.stringify([photoId]));
 try{
  await api(`/projects/${projectId}/survey/items/${encodeURIComponent(control.dataset.itemPhotoId)}/photos`,{method:'POST',body:formData});
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  showNotice('นำรูปออกแล้ว',false,false);
 }catch(error){
  if(list.isConnected){list.insertBefore(card,next?.isConnected?next:null);updateButton()}
  showNotice(error.message,true,false);
 }
}
function rowItemLabel(row){return row.querySelector('[data-survey-label]')?.value.trim()||row.querySelector('.survey-subitem-label')?.textContent.trim()||''}
async function reviewProject(id,decision,refresh=()=>openProject(id)){let note='';if(decision==='changes_requested'){const response=prompt('ระบุรายการที่ต้องแก้ไข (ไม่บังคับ)');if(response===null)return;note=response.trim()}try{await api('/projects/'+id+'/review',{method:'POST',body:JSON.stringify({decision,note})});showNotice(decision==='approved'?'รับรองงานเรียบร้อย':'ส่งงานกลับให้แก้ไขแล้ว');await refresh()}catch(e){showNotice(e.message,true)}}
function checkCard(i){return `<article class="check-card" data-inspection="${i.inspection_id}"><div class="check-title"><div><h4>${esc(i.item_code||'')} ${esc(i.item_name)}</h4><p>${esc(i.inspection_guidance||'ตรวจสอบตามขั้นตอนที่กำหนด')}</p></div><span class="tag ${statusClass[i.result]}">${statusText[i.result]}</span></div>${i.inspector_name?'<p class="small muted">Recorded by: '+esc(i.inspector_name)+(i.inspected_at?' | '+new Date(i.inspected_at).toLocaleString():'')+'</p>':''}${i.acceptance_criteria?`<div class="criteria"><b>เกณฑ์การผ่าน:</b> ${esc(i.acceptance_criteria)}</div>`:''}<div class="result-options">${[['pass','✓ ผ่าน'],['fail','✕ ไม่ผ่าน'],['na','ไม่เกี่ยวข้อง'],['pending','ล้างผลตรวจ']].map(([v,t])=>`<button class="result-btn ${i.result===v?'selected '+(v==='pending'?'':v):''}" data-result="${v}" data-id="${i.inspection_id}">${t}</button>`).join('')}</div><label class="note-input">หมายเหตุ / รายละเอียดข้อบกพร่อง<textarea class="note-text" rows="2" placeholder="ระบุรายละเอียด...">${esc(i.note||'')}</textarea></label><div class="photo-row">${(i.photos||[]).map(p=>`<a class="saved-photo-link" target="_blank" rel="noopener"><img class="photo-thumb saved-photo" data-photo-id="${p.id}" alt="หลักฐานการตรวจ"></a>`).join('')}</div><label class="photo-upload">＋ เพิ่มรูปหลักฐาน<input type="file" class="photo-files" accept="image/jpeg,image/png,image/webp" multiple></label><span class="small muted">JPG/PNG/WEBP ไม่เกิน 8 MB ต่อรูป · เลือกแล้วกดบันทึกผลตรวจเพื่ออัปโหลด</span><div class="form-actions"><button class="btn primary save-check" data-id="${i.inspection_id}">บันทึกผลตรวจ</button></div></article>`}
function wireCheckCards(){
 $$('.saved-photo').forEach(async image=>{try{const response=await api('/photos/'+encodeURIComponent(image.dataset.photoId)+'/content');const objectUrl=URL.createObjectURL(await response.blob());if(!image.isConnected){URL.revokeObjectURL(objectUrl);return}image.src=objectUrl;image.dataset.objectUrl=objectUrl;if(image.parentElement?.classList.contains('saved-photo-link'))image.parentElement.href=objectUrl}catch(error){if(image.isConnected){image.alt='โหลดรูปหลักฐานไม่สำเร็จ';image.title=error.message}}});
 $$('.check-card').forEach(card=>{
  const editable=currentCanEditProject;
  if(!editable){card.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);card.querySelector('.save-check').hidden=true}
  let selected=card.querySelector('.result-btn.selected')?.dataset.result||'pending';
  card.querySelectorAll('.result-btn').forEach(button=>button.onclick=()=>{selected=button.dataset.result;card.querySelectorAll('.result-btn').forEach(item=>item.classList.remove('selected','pass','fail','na'));button.classList.add('selected');if(selected!=='pending')button.classList.add(selected)});
  card.querySelector('.save-check').onclick=async()=>{
   const id=card.dataset.inspection,note=card.querySelector('.note-text').value,cardTop=card.getBoundingClientRect().top;
   try{
    await api('/inspections/'+id,{method:'PUT',body:JSON.stringify({result:selected,note})});
    const input=card.querySelector('.photo-files');
    if(input.files.length){const fd=new FormData();[...input.files].forEach(file=>fd.append('photos',file));await api('/inspections/'+id+'/photos',{method:'POST',body:fd})}
    card.querySelectorAll('.local-photo-preview img').forEach(image=>URL.revokeObjectURL(image.src));
    showNotice('บันทึกผลตรวจและรูปหลักฐานแล้ว',false,false);
    await openProject(currentProject);
    const refreshedCard=document.querySelector(`.check-card[data-inspection="${id}"]`);
    if(refreshedCard){const adjustment=refreshedCard.getBoundingClientRect().top-cardTop;if(Math.abs(adjustment)>1)window.scrollBy({top:adjustment,behavior:'auto'})}
   }catch(error){showNotice(error.message,true,false)}
  };
  card.querySelector('.photo-files').onchange=event=>{
   const row=card.querySelector('.photo-row');
   row.querySelectorAll('.local-photo-preview').forEach(link=>{const image=link.querySelector('img');if(image)URL.revokeObjectURL(image.src);link.remove()});
   if(event.target.files.length>8){showNotice('เลือกภาพได้ไม่เกิน 8 รูปต่อครั้ง',true);event.target.value='';return}
   [...event.target.files].forEach(file=>{const link=document.createElement('a'),image=document.createElement('img');link.className='local-photo-preview';link.title='รูปตัวอย่าง · ยังไม่ได้บันทึก';image.className='photo-thumb';image.alt='ตัวอย่างรูปหลักฐานที่เลือก';image.src=URL.createObjectURL(file);link.href=image.src;link.target='_blank';link.rel='noopener';link.appendChild(image);row.appendChild(link)});
  };
 });
}
async function checklist(){const cats=await api('/categories');$('#pageContent').innerHTML=`<div class="page-head"><div><h3>จัดการรายการตรวจสอบ</h3><p>จัดหมวดหมู่และกำหนดเกณฑ์การตรวจสำหรับโครงการใหม่</p></div><div class="card-actions"><button id="addCategory" class="btn secondary">＋ หมวดหมู่</button><button id="addItem" class="btn primary">＋ รายการตรวจ</button></div></div><div class="panel"><div class="panel-head"><h3>หมวดหมู่และจำนวนรายการ</h3></div><div class="table-wrap"><table><thead><tr><th>หมวดหมู่</th><th>รายละเอียด</th><th>จำนวนรายการ</th></tr></thead><tbody>${cats.map(c=>`<tr><td>${esc(c.category_name)}</td><td>${esc(c.description||'-')}</td><td>${c.item_count}</td></tr>`).join('')}</tbody></table></div></div><div class="panel"><h3>เพิ่มรายการตรวจสอบ</h3><p class="muted">รายการใหม่จะถูกใช้กับโครงการที่สร้างหลังจากนี้</p><form id="itemForm"><div class="field-grid"><label>หมวดหมู่ *<select name="category_id" required>${cats.map(c=>`<option value="${c.id}">${esc(c.category_name)}</option>`).join('')}</select></label><label>รหัสรายการ<input name="item_code" placeholder="เช่น MNT-007"></label><label class="wide">ชื่อรายการตรวจ *<input name="item_name" required></label><label class="wide">แนวทางการตรวจ<textarea name="inspection_guidance" rows="2"></textarea></label><label class="wide">เกณฑ์การผ่าน<textarea name="acceptance_criteria" rows="2"></textarea></label></div><div class="form-actions"><button class="btn primary">บันทึกรายการ</button></div></form></div>`;
  $('#addCategory').onclick=()=>{modal(`<div class="modal-head"><h3>เพิ่มหมวดหมู่</h3><button class="close-btn" id="closeModal">✕</button></div><form id="catForm"><label>ชื่อหมวดหมู่ *<input name="category_name" required></label><label style="margin-top:12px">รายละเอียด<textarea name="description" rows="3"></textarea></label><div class="form-actions"><button class="btn primary">บันทึก</button></div></form>`);$('#closeModal').onclick=closeModal;$('#catForm').onsubmit=async e=>{e.preventDefault();try{await api('/categories',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});closeModal();showNotice('เพิ่มหมวดหมู่แล้ว');checklist()}catch(err){showNotice(err.message,true)}}};
 $('#addItem').onclick=()=>$('#itemForm').scrollIntoView({behavior:'smooth'});$('#itemForm').onsubmit=async e=>{e.preventDefault();try{await api('/items',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});showNotice('เพิ่มรายการตรวจแล้ว');checklist()}catch(err){showNotice(err.message,true)}}
}
async function users(){
 const rows=await api('/users');
 const managers=rows.filter(u=>u.role!=='field_worker'),fieldWorkers=rows.filter(u=>u.role==='field_worker');
 const pendingCount=fieldWorkers.filter(u=>u.approval_status==='pending').length;
 const table=group=>group.length?`<div class="table-wrap"><table><thead><tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาท</th><th>สถานะการใช้งาน</th><th>จัดการ</th></tr></thead><tbody>${group.map(u=>{const pending=u.role==='field_worker'&&u.approval_status==='pending';const rejected=u.role==='field_worker'&&u.approval_status==='rejected';const state=pending?'รออนุมัติ':rejected?'ไม่อนุมัติ':!u.is_active?'ปิดใช้งาน':u.presence==='online'?'ออนไลน์':'ออฟไลน์';const color=pending?'pending':rejected||!u.is_active?'fail':u.presence==='online'?'pass':'';const isSelf=String(u.id)===String(currentUser.id);const reviewActions=pending?`<button class="btn primary" data-approve-user="${u.id}" style="padding:6px 10px;font-size:11px">อนุมัติ</button><button class="btn danger" data-reject-user="${u.id}" style="padding:6px 10px;font-size:11px">ไม่อนุมัติ</button>`:'';return `<tr><td>${esc(u.full_name)}</td><td>${esc(u.email)}</td><td>${u.role==='admin'?'ผู้ดูแลระบบ':'พนักงานลงพื้นที่'}</td><td><span class="tag ${color}" data-presence-user="${u.id}">${state}</span></td><td><div class="card-actions" style="margin:0">${reviewActions}<button class="btn danger" data-delete-user="${u.id}" ${isSelf?'disabled title="ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้"':''} style="padding:6px 10px;font-size:11px">ลบ</button></div></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty">ยังไม่มีบัญชีในส่วนนี้</div>';
 $('#pageContent').innerHTML=`<div class="page-head"><div><h3>ผู้ใช้งานระบบ</h3><p>แยกบัญชีผู้ดูแลระบบและพนักงานลงพื้นที่</p>${pendingCount?`<p class="small" style="color:var(--amber);margin-top:7px">มีใบสมัครรออนุมัติ ${pendingCount} ราย</p>`:''}</div><button id="newUser" class="btn primary">＋ เพิ่มผู้ใช้</button></div><div class="panel"><div class="panel-head"><h3>ส่วนผู้ดูแลระบบ <span class="tag">${managers.length} บัญชี</span></h3></div>${table(managers)}</div><div class="panel"><div class="panel-head"><h3>ส่วนพนักงานลงพื้นที่ <span class="tag">${fieldWorkers.length} บัญชี</span></h3></div>${table(fieldWorkers)}</div>`;
 async function reviewUser(button,decision){const user=rows.find(u=>String(u.id)===button.dataset[decision==='approved'?'approveUser':'rejectUser']);if(!user)return;const action=decision==='approved'?'อนุมัติ':'ไม่อนุมัติ';if(!window.confirm(`ยืนยัน${action}บัญชีพนักงานลงพื้นที่ “${user.full_name}” (${user.email}) หรือไม่?`))return;button.disabled=true;try{await api('/users/'+encodeURIComponent(user.id)+'/approval',{method:'PATCH',body:JSON.stringify({decision})});showNotice(decision==='approved'?'อนุมัติบัญชีแล้ว':'ไม่อนุมัติคำขอแล้ว');await users()}catch(err){showNotice(err.message,true);button.disabled=false}}
 document.querySelectorAll('[data-approve-user]').forEach(button=>button.onclick=()=>reviewUser(button,'approved'));
 document.querySelectorAll('[data-reject-user]').forEach(button=>button.onclick=()=>reviewUser(button,'rejected'));
 document.querySelectorAll('[data-delete-user]').forEach(button=>{button.onclick=async()=>{const user=rows.find(u=>String(u.id)===button.dataset.deleteUser);if(!user)return;const confirmed=window.confirm(`ต้องการลบบัญชี “${user.full_name}” (${user.email}) หรือไม่?\n\nประวัติการทำรายการยังอยู่ แต่ชื่อผู้ใช้นี้จะถูกนำออกจากโครงการและรายการตรวจเดิม`);if(!confirmed)return;button.disabled=true;try{const result=await api('/users/'+encodeURIComponent(user.id),{method:'DELETE'});showNotice(result.projects_unassigned?'ลบบัญชีแล้ว โครงการเดิม '+result.projects_unassigned+' โครงการยังอยู่ในระบบและรอมอบหมายใหม่':'ลบบัญชีผู้ใช้งานแล้ว');await users()}catch(err){showNotice(err.message,true);button.disabled=false}}});
 $('#newUser').onclick=()=>{modal(`<div class="modal-head"><h3>เพิ่มผู้ใช้งาน</h3><button class="close-btn" id="closeModal">✕</button></div><p class="small muted">กรอกชื่อและใช้อีเมลที่ยังไม่เคยลงทะเบียนในระบบ</p><form id="userForm" autocomplete="off"><div class="field-grid"><label class="wide">ชื่อ-นามสกุล *<input name="full_name" autocomplete="off" placeholder="ชื่อพนักงาน" required></label><label class="wide">อีเมล *<input name="new_user_email" type="email" autocomplete="new-email" placeholder="name@company.com" required></label><label class="wide">รหัสผ่าน (อย่างน้อย 10 ตัวอักษร) *<input name="new_user_password" type="password" autocomplete="new-password" minlength="10" placeholder="ตั้งรหัสผ่านใหม่" required></label><label class="wide">บทบาท<select name="role"><option value="field_worker">พนักงานลงพื้นที่</option><option value="admin">ผู้ดูแลระบบ</option></select></label></div><p id="userFormError" class="error" role="alert"></p><div class="form-actions"><button class="btn primary">สร้างบัญชี</button></div></form>`);$('#closeModal').onclick=closeModal;$('#userForm').onsubmit=async e=>{e.preventDefault();$('#userFormError').textContent='';const form=new FormData(e.target);const payload={full_name:form.get('full_name'),email:form.get('new_user_email'),password:form.get('new_user_password'),role:form.get('role')};if(!String(payload.full_name||'').trim()){ $('#userFormError').textContent='กรุณากรอกชื่อ-นามสกุล';return }try{await api('/users',{method:'POST',body:JSON.stringify(payload)});closeModal();showNotice('เพิ่มผู้ใช้งานแล้ว');users()}catch(err){$('#userFormError').textContent=err.message}}}
}async function refreshUserPresence(){if(currentPage!=='users'||$('#modalRoot').innerHTML)return;const rows=await api('/users');rows.forEach(u=>{const badge=document.querySelector(`[data-presence-user="${u.id}"]`);if(!badge)return;const pending=u.role==='field_worker'&&u.approval_status==='pending';const rejected=u.role==='field_worker'&&u.approval_status==='rejected';const online=u.is_active&&u.presence==='online';badge.textContent=pending?'รออนุมัติ':rejected?'ไม่อนุมัติ':!u.is_active?'ปิดใช้งาน':online?'ออนไลน์':'ออฟไลน์';badge.className=`tag ${pending?'pending':rejected||!u.is_active?'fail':online?'pass':''}`})}setInterval(()=>refreshUserPresence().catch(()=>{}),30000);
if(token)initApp();
