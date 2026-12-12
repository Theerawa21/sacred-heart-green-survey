(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('survey-form'), fields = $('form-fields'), zone = $('zone'), unit = $('unit');
  const activities = $('activities'), notice = $('notice');
  const reporter = $('reporter-name'), project = $('project-name');
  const historyGroups = new Map();
  let entered = false, editing = null;
  const entryFields = $('entry-fields');
  let historyVersion = 0, historyPage = 0;
  let registry = [], maxBatch = 30, maxName = 200, nextId = 0, saving = false, loading = false;
  const isPreview = !!window.SHG_PREVIEW;
  if (isPreview) $('demo-banner').hidden = false;

  function show(message, kind = 'error', focus = true) {
    notice.textContent = message;
    notice.className = 'notice ' + kind;
    notice.hidden = false;
    if (focus) notice.focus();
  }
  function clearNotice() { notice.hidden = true; notice.textContent = ''; }
  function normalize(text) { return text.normalize('NFC').replace(/\s+/gu, ' ').trim(); }
  function callServer(method, payload) {
    if (window.SHG_API) return window.SHG_API.call(method, payload);
    if (isPreview) return window.SHG_PREVIEW.call(method, payload);
    return new Promise((resolve, reject) => {
      if (!window.google || !google.script || !google.script.run) {
        reject(new Error('กรุณาเปิดผ่านลิงก์เว็บแอป Google Apps Script ที่ผู้ดูแลส่งให้')); return;
      }
      const runner = google.script.run.withSuccessHandler(resolve).withFailureHandler(reject);
      if (method === 'getUnits') runner.getUnits();
      else if (method === 'getActivityHistory') runner.getActivityHistory(payload);
      else runner.saveActivities(payload);
    });
  }
  function addActivity(focus = true) {
    if (activities.children.length >= maxBatch) return;
    const id = 'activity-' + (++nextId);
    const row = document.createElement('div'); row.className = 'activity-row';
    const heading = document.createElement('div'); heading.className = 'activity-label';
    const label = document.createElement('label'); label.htmlFor = id;
    const counter = document.createElement('span'); counter.className = 'activity-counter'; counter.id = id + '-counter'; counter.textContent = '0 / ' + maxName;
    heading.append(label, counter);
    const wrap = document.createElement('div'); wrap.className = 'activity-input-wrap';
    const input = document.createElement('input'); input.id = id; input.type = 'text'; input.maxLength = maxName;
    input.placeholder = 'เช่น กิจกรรมคัดแยกขยะ'; input.autocomplete = 'off'; input.setAttribute('aria-describedby',counter.id);
    input.addEventListener('input', () => { counter.textContent = input.value.length + ' / ' + maxName; input.removeAttribute('aria-invalid'); });
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'remove-button'; remove.textContent = '×';
    remove.addEventListener('click', () => {
      if (saving) return;
      const adjacent = row.previousElementSibling || row.nextElementSibling;
      row.remove(); if (!activities.children.length) addActivity(false); renumber();
      (adjacent ? adjacent.querySelector('input') : activities.querySelector('input')).focus();
    });
    wrap.append(input, remove); row.append(heading, wrap); activities.append(row); renumber();
    if (focus) input.focus();
  }
  function renumber() {
    Array.from(activities.children).forEach((row, i) => {
      row.querySelector('label').textContent = 'กิจกรรมย่อยที่ ' + (i + 1);
      row.querySelector('button').setAttribute('aria-label', 'ลบกิจกรรมที่ ' + (i + 1));
    });
    $('add-activity').disabled = saving || activities.children.length >= maxBatch;
  }
  function filterUnits() {
    resetHistory();
    unit.replaceChildren(new Option(zone.value ? 'เลือกหน่วยงาน' : 'กรุณาเลือกเขตก่อน', ''));
    const matches = registry.filter(u => u.zone === zone.value);
    matches.forEach(u => unit.add(new Option(u.name, u.id)));
    unit.disabled = !matches.length;
    $('unit-hint').textContent = !zone.value ? 'รายชื่อจะแสดงตามเขตที่เลือก' : matches.length
      ? 'พบ ' + matches.length + ' หน่วยงานในเขตนี้'
      : 'กลุ่มนี้ยังไม่มีรายชื่อหน่วยงานที่เปิดใช้งาน กรุณาติดต่อผู้ดูแล';
    zone.removeAttribute('aria-invalid'); unit.removeAttribute('aria-invalid');
  }
  async function loadUnits() {
    if (loading || saving) return;
    loading = true; fields.disabled = true; entryFields.disabled = true; $('loading').hidden = false; $('retry-load').hidden = true; clearNotice();
    try {
      const data = await callServer('getUnits');
      if (!data || !Array.isArray(data.units) || !Array.isArray(data.zones)) throw new Error('ข้อมูลทะเบียนไม่สมบูรณ์ กรุณาลองโหลดใหม่');
      registry = data.units; maxBatch = data.maxBatch || 30; maxName = data.maxName || 200;
      const previousZone = zone.value;
      zone.replaceChildren(new Option('เลือกเขตที่สังกัด', ''));
      data.zones.forEach(z => zone.add(new Option(z, z)));
      if (data.zones.includes(previousZone)) zone.value = previousZone;
      filterUnits(); fields.disabled = false; entryFields.disabled = false;
    } catch (error) {
      show(error.message || 'โหลดรายชื่อไม่สำเร็จ กรุณาลองใหม่', 'error', false); $('retry-load').hidden = false;
    } finally { loading = false; $('loading').hidden = true; }
  }
  function validate() {
    if (!zone.value) { zone.setAttribute('aria-invalid','true'); zone.focus(); throw new Error('กรุณาเลือกเขตที่สังกัด'); }
    if (!unit.value || !registry.some(u => u.id === unit.value && u.zone === zone.value)) {
      unit.setAttribute('aria-invalid','true'); unit.focus(); throw new Error('กรุณาเลือกหน่วยงาน หากไม่มีรายชื่อให้ติดต่อผู้ดูแล');
    }
    const reporterName = normalize(reporter.value);
    if (!reporterName || reporterName.length > 120) { reporter.setAttribute('aria-invalid','true'); reporter.focus(); throw new Error('กรุณากรอกชื่อผู้กรอก ไม่เกิน 120 ตัวอักษร'); }
    const names = [], seen = new Set();
    for (const input of activities.querySelectorAll('input')) {
      const name = normalize(input.value); if (!name) continue;
      if (name.length > maxName) { input.focus(); throw new Error('ชื่อกิจกรรมต้องไม่เกิน 200 ตัวอักษร'); }
      if (seen.has(name)) { input.setAttribute('aria-invalid','true'); input.focus(); throw new Error('กิจกรรมนี้ได้รับการบันทึกแล้วในรายการที่กำลังส่ง: ' + name + ' กรุณาลบรายการซ้ำ'); }
      names.push(name); seen.add(name);
    }
    if (!names.length) { activities.querySelector('input').focus(); throw new Error('กรุณากรอกกิจกรรมอย่างน้อย 1 รายการ'); }
    const projectName = normalize(project.value);
    if (!projectName || projectName.length > 200) { project.focus(); throw new Error('กรุณากรอกชื่อโครงการ ไม่เกิน 200 ตัวอักษร'); }
    return { unitId: unit.value, reporterName: reporterName, projectName, activities: names };
  }
  function resetHistory() {
    historyVersion++; historyPage = 0; $('history-panel').hidden = true;
    $('history-list').replaceChildren(); historyGroups.clear(); $('history-more').hidden = true;
    $('view-history').disabled = false;
  }
  async function loadHistory(page = 0) {
    if (saving || loading) return;
    if (!zone.value || !unit.value) { show('กรุณาเลือกเขตและหน่วยงานเพื่อดูข้อมูลย้อนหลัง'); return; }
    const selectedUnit = unit.value, version = ++historyVersion;
    $('history-panel').hidden = false; $('history-title').textContent = 'ข้อมูลย้อนหลัง';
    $('history-status').textContent = 'กำลังโหลดข้อมูลย้อนหลัง…';
    $('view-history').disabled = true; $('history-more').disabled = true;
    if (!page) { $('history-list').replaceChildren(); historyGroups.clear(); }
    try {
      const result = await callServer('getActivityHistory', {unitId:selectedUnit, page:page});
      if (version !== historyVersion || selectedUnit !== unit.value) return;
      if (!result || result.unitId !== selectedUnit || !Array.isArray(result.items)) throw new Error('ข้อมูลย้อนหลังไม่สมบูรณ์ กรุณาลองใหม่');
      $('history-title').textContent = 'ข้อมูลย้อนหลัง — ' + result.unitName;
      $('history-status').textContent = result.total ? 'บันทึกแล้วทั้งหมด ' + result.total + ' กิจกรรม · เรียงจากรายการล่าสุด' : 'หน่วยงานนี้ยังไม่มีข้อมูลกิจกรรมที่บันทึกไว้';
      result.items.forEach(item => {
        const row = document.createElement('li'), name = document.createElement('p'), meta = document.createElement('p');
        name.className = 'history-name'; name.textContent = item.name;
        meta.className = 'history-meta';
        const date = item.createdAt ? new Date(item.createdAt) : null;
        const when = date && !isNaN(date.getTime()) ? new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(date) : 'ไม่ระบุวันที่';
        meta.textContent = 'ผู้กรอก: ' + (item.reporterName || 'ไม่ระบุ') + ' · ' + when;
        row.append(name,meta);
        if (item.id && item.reporterName === normalize(reporter.value)) {
          const actions = document.createElement('div'); actions.className = 'row-actions';
          for (const [label, remove] of [['แก้ไข',false],['ลบกิจกรรม',true]]) {
            const button = document.createElement('button'); button.type='button'; button.className='text-button'; button.textContent=label;
            button.addEventListener('click',()=>openChange(item,remove)); actions.append(button);
          }
          row.append(actions);
        }
        const key = item.projectName || '';
        if (!historyGroups.has(key)) {
          const group = document.createElement('li'), title = document.createElement('h4'), list = document.createElement('ol');
          group.className = 'project-group'; title.textContent = key ? 'โครงการ: ' + key : 'กิจกรรมเดิม (ยังไม่ระบุโครงการ)';
          list.className = 'project-activities'; group.append(title,list); $('history-list').append(group); historyGroups.set(key,list);
        }
        historyGroups.get(key).append(row);
      });
      historyPage = result.page; $('history-more').hidden = !result.hasMore;
    } catch(error) {
      if (version === historyVersion) $('history-status').textContent = error.message || 'โหลดข้อมูลย้อนหลังไม่สำเร็จ กรุณากดดูข้อมูลย้อนหลังอีกครั้ง';
    } finally {
      if (version === historyVersion) { $('view-history').disabled = false; $('history-more').disabled = false; }
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (saving || loading || !entered) return; clearNotice();
    let payload;
    try { payload = validate(); } catch (error) { show(error.message, 'error', false); return; }
    resetHistory(); saving = true; fields.disabled = true; $('view-history').disabled = true; form.setAttribute('aria-busy','true'); $('save-label').textContent = 'กำลังบันทึกข้อมูล…';
    show('กำลังส่งข้อมูล กรุณารอการยืนยันจากระบบ', 'info', false);
    // Do not cancel a write on a client timeout: the server may still commit it.
    const slow = setTimeout(() => { if (saving) show('ระบบใช้เวลานานกว่าปกติ กรุณารอการยืนยัน หากปิดหน้านี้ให้ติดต่อผู้ดูแลเพื่อตรวจข้อมูลก่อนส่งใหม่', 'info', false); }, 25000);
    try {
      const result = await callServer('saveActivities', payload);
      if (!result || result.ok !== true || result.count !== payload.activities.length) throw new Error('ยังยืนยันการบันทึกไม่ได้ กรุณาติดต่อผู้ดูแลก่อนส่งซ้ำ');
      activities.replaceChildren(); addActivity(false);
      show(result.message + '\nบันทึก ' + result.count + ' กิจกรรมแล้ว กด “ประวัติ / แก้ไข / ลบ” เพื่อตรวจรายการ', 'success');
    } catch (error) {
      show(error.message || 'เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ ข้อมูลที่กรอกยังอยู่ กรุณาลองส่งรายการเดิมอีกครั้ง หากแจ้งว่าซ้ำให้ติดต่อผู้ดูแล');
    } finally {
      clearTimeout(slow); saving = false; fields.disabled = false; form.removeAttribute('aria-busy');
      $('save-label').textContent = 'บันทึกข้อมูล'; $('view-history').disabled = false; renumber();
    }
  });
  function tab(history) {
    if (!entered || saving) return;
    clearNotice(); form.hidden = history;
    $('open-add').setAttribute('aria-pressed', String(!history));
    $('open-history').setAttribute('aria-pressed', String(history));
    if (history) loadHistory(0); else resetHistory();
  }
  $('entry-form').addEventListener('submit', event => {
    event.preventDefault(); if (loading || saving || entryFields.disabled) return;
    if (!zone.value || !registry.some(u => u.id === unit.value && u.zone === zone.value)) { show('กรุณาเลือกเขตและวัด / หน่วยงานให้ครบ'); return; }
    const name = normalize(reporter.value);
    if (!name || name.length > 120 || /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(name)) { show('กรุณากรอกชื่อผู้กรอก 1–120 ตัวอักษร โดยไม่มีอักขระควบคุม'); reporter.focus(); return; }
    reporter.value = name; entered = true; $('entry-form').hidden = true; $('workspace').hidden = false;
    $('session-unit').textContent = registry.find(u => u.id === unit.value).name;
    $('session-reporter').textContent = zone.value + ' · ผู้กรอก: ' + name;
    $('form-title').textContent = 'จัดการกิจกรรม'; tab(false); activities.querySelector('input').focus();
  });
  $('leave-system').addEventListener('click', () => {
    if (saving || (Array.from(activities.querySelectorAll('input')).some(i => i.value.trim()) && !window.confirm('มีกิจกรรมที่ยังไม่บันทึก ต้องการเปลี่ยนผู้กรอกและทิ้งข้อมูลที่ยังไม่บันทึกหรือไม่?'))) return;
    entered = false; resetHistory(); activities.replaceChildren(); addActivity(false);
    $('workspace').hidden = true; $('entry-form').hidden = false; $('form-title').textContent = 'เข้าใช้งานระบบกิจกรรม'; clearNotice(); zone.focus();
  });
  $('open-add').addEventListener('click', () => tab(false));
  $('open-history').addEventListener('click', () => tab(true));
  function openChange(item, remove) {
    if (saving || !entered) return;
    editing = {item, remove}; $('edit-project').value = item.projectName || ''; $('edit-project-field').hidden = remove; $('dialog-title').textContent = remove ? 'ยืนยันลบกิจกรรม' : 'แก้ไขกิจกรรม';
    $('dialog-description').textContent = remove ? 'ต้องการลบ “' + item.name + '” หรือไม่? ระบบจะเก็บสำเนาไว้ให้ผู้ดูแลกู้คืน' : 'แก้ไขชื่อกิจกรรม แล้วกดยืนยัน';
    $('edit-name').value = item.name; $('edit-name').hidden = remove; $('edit-name').previousElementSibling.hidden = remove;
    $('dialog-error').textContent = ''; $('confirm-change').textContent = remove ? 'ยืนยันลบ' : 'บันทึกการแก้ไข'; $('activity-dialog').showModal();
  }
  $('cancel-change').addEventListener('click', () => { if (!saving) $('activity-dialog').close(); });
  $('activity-dialog').addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  $('change-form').addEventListener('submit', async event => {
    event.preventDefault(); if (saving || !editing || !entered) return;
    const name = normalize($('edit-name').value);
    const projectName = normalize($('edit-project').value);
    if (!editing.remove && (!name || name.length > maxName)) { $('dialog-error').textContent = 'กรุณากรอกชื่อกิจกรรม 1–200 ตัวอักษร'; return; }
    saving = true; $('confirm-change').disabled = true; $('cancel-change').disabled = true; $('edit-name').disabled = true; $('edit-project').disabled = true;
    $('dialog-error').textContent = 'กำลังดำเนินการ กรุณารอการยืนยัน…';
    try {
      const result = await callServer(editing.remove ? 'deleteActivity' : 'updateActivity', {unitId:unit.value, reporterName:reporter.value, activityId:editing.item.id, expectedName:editing.item.name, expectedProject:editing.item.projectName || '', projectName:projectName || undefined, name});
      if (!result || result.ok !== true) throw new Error('ยังยืนยันผลไม่ได้ กรุณาตรวจประวัติก่อนลองใหม่');
      $('activity-dialog').close(); saving = false; await loadHistory(0); show(result.message, 'success');
    } catch (error) { $('dialog-error').textContent = error.message || 'ดำเนินการไม่สำเร็จ กรุณาตรวจประวัติก่อนลองใหม่'; }
    finally { saving = false; $('confirm-change').disabled = false; $('cancel-change').disabled = false; $('edit-name').disabled = false; $('edit-project').disabled = false; }
  });
  zone.addEventListener('change', () => { clearNotice(); filterUnits(); });
  unit.addEventListener('change', () => {clearNotice(); resetHistory();});
  reporter.addEventListener('input', () => reporter.removeAttribute('aria-invalid'));
  $('view-history').addEventListener('click', () => loadHistory(0));
  $('history-more').addEventListener('click', () => loadHistory(historyPage + 1));
  $('add-activity').addEventListener('click', () => { if (!saving) addActivity(); });
  $('retry-load').addEventListener('click', loadUnits);
  window.addEventListener('beforeunload', event => { if(saving) {event.preventDefault(); event.returnValue = ''; } });
  addActivity(false); loadUnits();
})();

