(() => {
  const monthTitle = document.getElementById('month-title');
  const grid = document.getElementById('calendar-grid');
  const dayTitle = document.getElementById('day-title');
  const dayType = document.getElementById('day-type');
  const localDate = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate()); };
  const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let selected = localDate();
  let todayKey = dateKey(localDate());
  let refreshTimer;
  const key = 'monthly-planner-v1';
  const emptyPlan = () => ({ version: 1, clients: [], assignees: [], tasks: [], days: {} });
  let plan = emptyPlan(), original = null, editable = false, busy = false, editingId = null, storageAvailable = false, canRestore = false, pendingBackup = null;
  const $ = id => document.getElementById(id);
  const statusNames = { planned: 'Запланировано', in_progress: 'В работе', waiting: 'Жду данные', done: 'Готово' };
  const validDate = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const [y,m,d] = value.split('-').map(Number); const dt = new Date(y,m-1,d); return y >= 100 && dt.getFullYear() === y && dt.getMonth() === m-1 && dt.getDate() === d; };
  const nonempty = s => typeof s === 'string' && !!s.trim();
  function validPlan(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.clients) || !Array.isArray(data.assignees) || !Array.isArray(data.tasks) || !data.days || typeof data.days !== 'object' || Array.isArray(data.days)) return false;
    const directory = list => list.every(x => x && nonempty(x.id) && nonempty(x.name)) && new Set(list.map(x => x.id)).size === list.length && new Set(list.map(x => x.name.trim().toLocaleLowerCase('ru'))).size === list.length;
    if (!directory(data.clients) || !directory(data.assignees) || new Set(data.tasks.map(x => x && x.id)).size !== data.tasks.length) return false;
    if (!data.tasks.every(t => t && nonempty(t.id) && nonempty(t.title) && validDate(t.plannedDate) && typeof t.note === 'string' && (t.clientId === null || data.clients.some(c => c.id === t.clientId)) && (t.assigneeId === null || data.assignees.some(c => c.id === t.assigneeId)) && (t.kind === 'task' ? Object.hasOwn(statusNames, t.status) && (t.status === 'done' ? validDate(t.completedDate) : t.completedDate === null) : t.kind === 'report' && validDate(t.deadline) && (t.preparedDate === null || validDate(t.preparedDate)) && (t.submittedDate === null || validDate(t.submittedDate))))) return false;
    return Object.entries(data.days).every(([date, day]) => validDate(date) && day && [null, 'workday', 'weekend'].includes(day.typeOverride) && (day.personalBlocks === null || Array.isArray(day.personalBlocks) && new Set(day.personalBlocks.map(x => x && x.id)).size === day.personalBlocks.length && day.personalBlocks.every(b => b && nonempty(b.id) && nonempty(b.title) && (b.category === undefined || ['personal','family'].includes(b.category)) && (b.completedDate === undefined || b.completedDate === null || validDate(b.completedDate)) && Number.isInteger(b.durationMinutes) && b.durationMinutes >= 1 && b.durationMinutes <= 1440 && (b.startTime === null || typeof b.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.startTime) && Number(b.startTime.slice(0,2))*60 + Number(b.startTime.slice(3)) + b.durationMinutes <= 1440))));
  }
  function showNotice(message, reload = false) { $('notice').textContent = message; $('notice').hidden = !message; $('reload-plan').hidden = !reload; $('dialog-reload').hidden = !reload; $('report-reload').hidden = !reload; $('personal-reload').hidden = !reload; $('backup-reload').hidden = !reload; if ($('task-dialog').open) $('task-error').textContent = message; if ($('report-dialog').open) $('report-error').textContent = message; if ($('personal-dialog').open) $('personal-error').textContent = message; if ($('backup-dialog').open) $('backup-error').textContent = message; }
  const locksAvailable = () => !!navigator.locks && typeof navigator.locks.request === 'function';
  function updateBackupControls() { $('backup-export').disabled = !storageAvailable; $('backup-dialog-export').disabled = !storageAvailable; $('backup-import').disabled = !canRestore; $('backup-confirm').disabled = !canRestore; }
  function disableOpenEditors() {
    for (const id of ['task','report','personal']) { const dialog = $(`${id}-dialog`); if (dialog.open) { dialog.querySelector('[type=submit]').disabled = true; $(`delete-${id}`).disabled = true; } }
    $('copy-report').disabled = true;
  }
  function disableMutationControls() {
    document.querySelectorAll('#add-task,#add-report,#add-personal,#day-override,#restore-template,#transfer-form input,#transfer-form button,#clients-form input,#clients-form button,#assignees-form input,#assignees-form button,#day-tasks input[type=checkbox],#day-deadlines input[type=checkbox],#personal-list input[type=checkbox]').forEach(control => { control.disabled = true; });
    document.querySelectorAll('.draggable-task').forEach(control => { control.draggable = false; });
    disableOpenEditors();
  }
  function storageUnavailable() {
    storageAvailable = false; canRestore = false; editable = false; updateBackupControls(); disableMutationControls();
    showNotice('Хранилище недоступно. План открыт только для просмотра. Проверьте доступ и обновите страницу.');
  }
  function loadPlan() {
    let raw;
    try {
      raw = localStorage.getItem(key); storageAvailable = true; original = raw; canRestore = locksAvailable();
      const parsed = raw === null ? emptyPlan() : JSON.parse(raw);
      if (!validPlan(parsed)) throw new Error('invalid');
      plan = parsed; editable = canRestore; updateBackupControls();
      showNotice(editable ? '' : 'Блокировка записи недоступна. План открыт только для просмотра.');
      return true;
    } catch (error) {
      editable = false; const invalid = error instanceof SyntaxError || error.message === 'invalid';
      if (!invalid) { storageAvailable = false; canRestore = false; }
      updateBackupControls();
      showNotice(invalid ? 'Сохранённый план повреждён или имеет неподдерживаемый формат. Данные не изменены. Вы можете восстановить план из проверенной копии.' : 'Хранилище недоступно. План открыт только для просмотра.');
      return false;
    }
  }
  async function savePlan(next, restoring = false) {
    if ((!editable && !(restoring && canRestore)) || busy) return false;
    busy = true; let locked = false;
    try {
      return await navigator.locks.request('monthly-planner-v1-write', { mode: 'exclusive' }, async () => {
        locked = true;
        let current; try { current = localStorage.getItem(key); } catch (error) { storageUnavailable(); return false; }
        if (current !== original) { showNotice('План изменился в другой вкладке. Загрузите актуальные данные и повторите действие.', true); return false; }
        const raw = JSON.stringify(next); localStorage.setItem(key, raw); original = raw; plan = next; editable = true; showNotice(''); return true;
      });
    } catch (error) { if (!locked) { editable = false; canRestore = false; updateBackupControls(); disableMutationControls(); } showNotice('Не удалось сохранить изменения: хранилище или блокировка недоступны. Прежний план сохранён.'); return false; }
    finally { busy = false; }
  }
  const uid = () => crypto.randomUUID();
  let draggingId = null;
  function enableDrag(element, task) {
    element.draggable = editable;
    if (!editable) return;
    element.classList.add('draggable-task');
    element.addEventListener('dragstart', event => { draggingId = task.id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.id); });
    element.addEventListener('dragend', () => { draggingId = null; document.querySelectorAll('.drop-target').forEach(cell => cell.classList.remove('drop-target')); });
  }
  async function moveByDrag(id, date) {
    const task = plan.tasks.find(t => t.id === id);
    if (!editable || !task || !validDate(date) || task.plannedDate === date) return;
    if (task.kind === 'task' && date < dateKey(localDate())) { showNotice('Нельзя перенести задачу на прошедшую дату. Выберите сегодня или будущий день.'); return; }
    if (task.kind === 'report' && date > task.deadline && !confirm(`День подготовки ${date} позже срока сдачи ${task.deadline}. Перенести отчёт?`)) return;
    if (await savePlan({ ...plan, tasks: plan.tasks.map(t => t.id === id ? { ...t, plannedDate: date } : t) })) {
      const [year,month,day] = date.split('-').map(Number); selected = new Date(year,month-1,day); render();
    }
  }
  const ordered = list => [...list].sort((a,b) => (a.status === 'done') - (b.status === 'done') || a.title.localeCompare(b.title, 'ru'));
  const nameOf = (list, id) => list.find(x => x.id === id)?.name;
  const details = t => [statusNames[t.status], nameOf(plan.clients,t.clientId), nameOf(plan.assignees,t.assigneeId)].filter(Boolean).join(' · ');
  const reportStatus = r => r.submittedDate ? 'Сдан' : r.preparedDate ? 'Подготовлен' : 'К подготовке';
  const reportWarnings = r => r.submittedDate ? [] : [...(r.deadline < todayKey ? ['Срок сдачи просрочен'] : []), ...(!r.preparedDate && r.plannedDate < todayKey ? ['Пропущена подготовка'] : [])];
  function reportButton(r, context = '') { const b = document.createElement('button'); b.type = 'button'; b.className = 'task-row work-item'; b.dataset.reportId = r.id; const title = document.createElement('strong'); title.textContent = r.title; const info = document.createElement('small'); info.textContent = [context, `Срок: ${r.deadline}`, reportStatus(r), nameOf(plan.clients,r.clientId), nameOf(plan.assignees,r.assigneeId)].filter(Boolean).join(' · '); b.append(title,info); const warnings = reportWarnings(r); if (warnings.length) { const warning = document.createElement('small'); warning.className = 'report-warning'; warning.textContent = warnings.join(' · '); b.append(warning); } if (context === 'Подготовка') enableDrag(b,r); b.addEventListener('click', () => openReport(r)); return b; }
  function fillReports(element, reports, empty, context = '') { element.replaceChildren(); if (!reports.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = empty; element.append(p); } reports.forEach(r => element.append(context === 'Срок сдачи' ? makeReportDayEntry(r,context) : reportButton(r,context))); }
  function makeReportDayEntry(report, context = 'Подготовка') {
    const row = document.createElement('div'); row.className = 'task-entry';
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = !!report.submittedDate; check.disabled = !editable; check.dataset.reportCheck = report.id; check.setAttribute('aria-label', `Отчёт сдан: ${report.title}`);
    const button = reportButton(report, context); if (check.checked) button.classList.add('is-completed');
    check.addEventListener('change', async () => { const previous = !!report.submittedDate, done = check.checked; check.disabled = true; const changed = { ...report, submittedDate: done ? dateKey(localDate()) : null }; if (await savePlan({ ...plan, tasks: plan.tasks.map(item => item.id === report.id ? changed : item) })) render(); else { check.checked = previous; check.disabled = !editable; } });
    row.append(check,button); return row;
  }
  function makeTaskButton(t) {
    const row = document.createElement('div'); row.className = 'task-entry';
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = t.status === 'done'; check.disabled = !editable; check.setAttribute('aria-label', `Выполнено: ${t.title}`); check.dataset.taskCheck = t.id;
    const button = document.createElement('button'); button.className = `task-row work-item${check.checked ? ' is-completed' : ''}`; button.type = 'button'; button.dataset.taskId = t.id; const title = document.createElement('strong'); title.textContent = t.title; const info = document.createElement('small'); info.textContent = details(t); button.append(title, info); enableDrag(button,t); button.addEventListener('click', () => openTask(t));
    check.addEventListener('change', async () => { const previous = t.status === 'done'; const done = check.checked; check.disabled = true; const changed = { ...t, status: done ? 'done' : 'planned', completedDate: done ? dateKey(localDate()) : null }; if (await savePlan({ ...plan, tasks: plan.tasks.map(item => item.id === t.id ? changed : item) })) render(); else { check.checked = previous; check.disabled = !editable; } });
    row.append(check,button); return row;
  }
  function renderTasks() {
    const dayTasks = $('day-tasks'); dayTasks.replaceChildren();
    const tasks = plan.tasks.filter(t => t.plannedDate === dateKey(selected)).sort((a,b) => ((a.kind === 'report' ? !!(a.preparedDate || a.submittedDate) : a.status === 'done') - (b.kind === 'report' ? !!(b.preparedDate || b.submittedDate) : b.status === 'done')) || a.title.localeCompare(b.title,'ru'));
    if (!tasks.length) { const p = document.createElement('p'); p.textContent = 'На этот день пока ничего не запланировано.'; dayTasks.append(p); }
    tasks.forEach(t => dayTasks.append(t.kind === 'report' ? makeReportDayEntry(t) : makeTaskButton(t)));
    const reports = plan.tasks.filter(t => t.kind === 'report');
    const byDeadline = (a,b) => a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title,'ru');
    fillReports($('day-deadlines'), reports.filter(r => r.deadline === dateKey(selected)).sort(byDeadline), 'На этот день сроков сдачи отчётов нет.', 'Срок сдачи');
    const now = localDate(); now.setDate(now.getDate() + 7); const end = dateKey(now);
    fillReports($('upcoming-reports'), reports.filter(r => !r.submittedDate && r.deadline >= todayKey && r.deadline <= end).sort(byDeadline), 'Ближайших сроков нет.');
    fillReports($('attention-reports'), reports.filter(r => reportWarnings(r).length).sort((a,b) => (a.deadline < todayKey ? 0 : 1) - (b.deadline < todayKey ? 0 : 1) || byDeadline(a,b)), 'Нет отчётов, требующих внимания.');
    for (const type of ['clients','assignees']) { const list = $(`${type}-list`); list.replaceChildren(); [...plan[type]].sort((a,b) => a.name.localeCompare(b.name, 'ru')).forEach(item => { const li = document.createElement('li'); li.textContent = item.name; list.append(li); }); }
    const list = $('transfer-list'); list.replaceChildren();
    const overdue = plan.tasks.filter(t => t.kind === 'task' && t.status !== 'done' && t.plannedDate < todayKey).sort((a,b) => a.plannedDate.localeCompare(b.plannedDate) || a.title.localeCompare(b.title,'ru'));
    if (!overdue.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Нет задач для переноса.'; list.append(p); }
    overdue.forEach(t => { const label = document.createElement('label'); label.className = 'transfer-item'; const input = document.createElement('input'); input.type = 'checkbox'; input.value = t.id; input.name = 'task'; input.disabled = !editable; const text = document.createElement('span'); text.textContent = `${t.plannedDate} · ${t.title} · ${details(t)}`; label.append(input,text); list.append(label); });
    $('add-task').disabled = !editable;
    $('add-report').disabled = !editable;
    document.querySelectorAll('#clients-form input, #clients-form button, #assignees-form input, #assignees-form button, #transfer-form button, #transfer-date').forEach(el => el.disabled = !editable);
  }
  function openTask(task) {
    editingId = task?.id || null; const form = $('task-form'); form.reset();
    form.elements.title.value = task?.title || ''; form.elements.plannedDate.value = task?.plannedDate || (dateKey(selected) < dateKey(localDate()) ? dateKey(localDate()) : dateKey(selected)); form.elements.note.value = task?.note || ''; form.elements.status.value = task?.status || 'planned';
    form.elements.status.disabled = !task;
    for (const [field, type] of [['clientId','clients'],['assigneeId','assignees']]) { const select = form.elements[field]; select.replaceChildren(new Option('Не выбран', '')); [...plan[type]].sort((a,b) => a.name.localeCompare(b.name,'ru')).forEach(item => select.add(new Option(item.name,item.id))); select.value = task?.[field] || ''; }
    $('completed-date').textContent = task?.completedDate ? `Дата выполнения: ${task.completedDate}` : '';
    $('task-error').textContent = ''; $('delete-task').hidden = !task; $('delete-task').disabled = !editable; form.querySelector('[type=submit]').disabled = !editable; $('task-dialog').showModal();
  }
  $('add-task').addEventListener('click', () => openTask(null));
  $('cancel-task').addEventListener('click', () => $('task-dialog').close());
  $('task-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, title = form.elements.title.value.trim(), plannedDate = form.elements.plannedDate.value, old = plan.tasks.find(t => t.id === editingId), status = old ? form.elements.status.value : 'planned';
    if (!title || !validDate(plannedDate) || !Object.hasOwn(statusNames,status)) { $('task-error').textContent = 'Укажите название и действительную дату.'; return; }
    if (plannedDate < dateKey(localDate()) && (!old || plannedDate !== old.plannedDate)) { $('task-error').textContent = 'Выберите дату не раньше сегодняшней.'; return; }
    const task = { id: old?.id || uid(), kind: 'task', title, plannedDate, clientId: form.elements.clientId.value || null, assigneeId: form.elements.assigneeId.value || null, note: form.elements.note.value, status, completedDate: status === 'done' ? old?.completedDate || dateKey(localDate()) : null };
    const next = { ...plan, tasks: old ? plan.tasks.map(t => t.id === old.id ? task : t) : [...plan.tasks,task] };
    if (await savePlan(next)) { $('task-dialog').close(); render(); }
  });
  $('delete-task').addEventListener('click', async () => { if (editingId && confirm('Удалить эту задачу?')) { if (await savePlan({ ...plan, tasks: plan.tasks.filter(t => t.id !== editingId) })) { $('task-dialog').close(); render(); } } });
  for (const type of ['clients','assignees']) $(type + '-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, input = form.elements.name, name = input.value.trim(), error = form.querySelector('.error');
    if (!name) { error.textContent = 'Введите имя.'; return; }
    if (plan[type].some(item => item.name.trim().toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))) { error.textContent = 'Такое имя уже есть в списке.'; return; }
    if (await savePlan({ ...plan, [type]: [...plan[type], { id: uid(), name }] })) { input.value = ''; error.textContent = ''; render(); }
  });
  $('transfer-date').value = todayKey;
  $('transfer-form').addEventListener('submit', async event => {
    event.preventDefault(); const ids = [...document.querySelectorAll('#transfer-list input:checked')].map(input => input.value), date = $('transfer-date').value;
    if (!ids.length || !validDate(date) || date < dateKey(localDate())) { $('transfer-error').textContent = 'Выберите задачи и дату не раньше сегодняшней.'; return; }
    if (await savePlan({ ...plan, tasks: plan.tasks.map(t => ids.includes(t.id) ? { ...t, plannedDate: date } : t) })) { $('transfer-error').textContent = ''; render(); }
  });
  $('reload-plan').addEventListener('click', () => { const dirty = $('task-dialog').open || $('report-dialog').open || $('personal-dialog').open || $('backup-dialog').open || ['clients','assignees'].some(type => $(type + '-form').elements.name.value.trim()) || document.querySelector('#transfer-list input:checked'); if (dirty && !confirm('Отказаться от несохранённых изменений и загрузить актуальный план?')) return; if (loadPlan()) { if ($('task-dialog').open) $('task-dialog').close(); if ($('report-dialog').open) $('report-dialog').close(); if ($('personal-dialog').open) $('personal-dialog').close(); if ($('backup-dialog').open) $('backup-dialog').close(); pendingBackup = null; for (const type of ['clients','assignees']) $(type + '-form').reset(); render(); } else { disableMutationControls(); } });
  $('dialog-reload').addEventListener('click', () => $('reload-plan').click());
  let reportId = null;
  function openReport(report, copying = false) {
    reportId = copying ? null : report?.id || null;
    const form = $('report-form'); form.reset();
    form.elements.title.value = report?.title || ''; form.elements.plannedDate.value = copying ? '' : report?.plannedDate || dateKey(selected);
    form.elements.deadline.value = copying ? '' : report?.deadline || ''; form.elements.note.value = report?.note || '';
    for (const [field,type] of [['clientId','clients'],['assigneeId','assignees']]) { const select = form.elements[field]; select.replaceChildren(new Option('Не выбран','')); [...plan[type]].sort((a,b) => a.name.localeCompare(b.name,'ru')).forEach(item => select.add(new Option(item.name,item.id))); select.value = report?.[field] || ''; }
    form.elements.prepared.checked = !copying && !!report?.preparedDate; form.elements.submitted.checked = !copying && !!report?.submittedDate;
    $('prepared-date').textContent = !copying && report?.preparedDate ? `(${report.preparedDate})` : ''; $('submitted-date').textContent = !copying && report?.submittedDate ? `(${report.submittedDate})` : '';
    $('report-warnings').textContent = !copying && report ? reportWarnings(report).join(' · ') : ''; $('report-error').textContent = '';
    $('delete-report').hidden = !reportId; $('copy-report').hidden = !reportId; $('delete-report').disabled = !editable; $('copy-report').disabled = !editable; form.querySelector('[type=submit]').disabled = !editable;
    $('report-dialog').showModal();
  }
  $('add-report').addEventListener('click', () => openReport(null));
  $('cancel-report').addEventListener('click', () => $('report-dialog').close());
  $('report-reload').addEventListener('click', () => $('reload-plan').click());
  $('copy-report').addEventListener('click', () => { const report = plan.tasks.find(t => t.id === reportId && t.kind === 'report'); if (report) { $('report-dialog').close(); openReport(report,true); } });
  $('delete-report').addEventListener('click', async () => { if (reportId && confirm('Удалить этот отчёт?') && await savePlan({ ...plan, tasks: plan.tasks.filter(t => t.id !== reportId) })) { $('report-dialog').close(); render(); } });
  $('report-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, old = plan.tasks.find(t => t.id === reportId && t.kind === 'report');
    const title = form.elements.title.value.trim(), plannedDate = form.elements.plannedDate.value, deadline = form.elements.deadline.value;
    if (!title || !validDate(plannedDate) || !validDate(deadline)) { $('report-error').textContent = 'Укажите название и действительные даты подготовки и сдачи.'; return; }
    if (plannedDate > deadline && !confirm(`День подготовки ${plannedDate} позже срока сдачи ${deadline}. Сохранить отчёт?`)) return;
    const report = { id: old?.id || uid(), kind:'report', title, plannedDate, deadline, clientId: form.elements.clientId.value || null, assigneeId: form.elements.assigneeId.value || null, note: form.elements.note.value, preparedDate: form.elements.prepared.checked ? old?.preparedDate || dateKey(localDate()) : null, submittedDate: form.elements.submitted.checked ? old?.submittedDate || dateKey(localDate()) : null };
    if (await savePlan({ ...plan, tasks: old ? plan.tasks.map(t => t.id === old.id ? report : t) : [...plan.tasks,report] })) { $('report-dialog').close(); render(); }
  });
  const blankDay = () => ({ typeOverride: null, personalBlocks: null });
  const dayFor = date => plan.days[date] || blankDay();
  const isWeekend = date => { const override = dayFor(dateKey(date)).typeOverride; return override === 'weekend' || (override === null && (date.getDay() === 0 || date.getDay() === 6)); };
  function templateFor(date) {
    const weekend = isWeekend(date);
    return [['study','Учёба',weekend ? 150 : 90],['training-1','Тренировка 1',30],['training-2','Тренировка 2',30],['walk','Прогулка',weekend ? 180 : 30],...(weekend ? [] : [['home','Дом и звонки',60]])].map(([id,title,durationMinutes]) => ({ id: `template-${id}`, title, durationMinutes, startTime: null }));
  }
  const blocksFor = date => dayFor(dateKey(date)).personalBlocks ?? templateFor(date);
  async function updateDay(date, day) { return savePlan({ ...plan, days: { ...plan.days, [date]: day } }); }
  let personalId = null;
  function openPersonal(block) {
    personalId = block?.id || null; const form = $('personal-form'); form.reset();
    form.elements.title.value = block?.title || ''; form.elements.category.value = block?.category || 'personal'; form.elements.durationMinutes.value = block?.durationMinutes ?? ''; form.elements.startTime.value = block?.startTime || '';
    $('personal-error').textContent = ''; $('delete-personal').hidden = !block; $('delete-personal').disabled = !editable; form.querySelector('[type=submit]').disabled = !editable; $('personal-dialog').showModal();
  }
  function renderPersonal() {
    const date = dateKey(selected), day = dayFor(date), list = $('personal-list'); list.replaceChildren();
    const blocks = blocksFor(selected);
    if (!blocks.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Личных занятий на этот день нет.'; list.append(p); }
    blocks.forEach(block => {
      const row = document.createElement('div'); row.className = 'task-entry';
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = !!block.completedDate; check.disabled = !editable; check.dataset.personalCheck = block.id; check.setAttribute('aria-label', `Выполнено: ${block.title}`);
      const button = document.createElement('button'); button.type = 'button'; button.className = `task-row personal-row ${block.category === 'family' ? 'family-item' : 'personal-item'}${check.checked ? ' is-completed' : ''}`; button.dataset.personalId = block.id; const title = document.createElement('strong'); title.textContent = block.title; const details = document.createElement('span'); details.textContent = [block.category === 'family' ? 'Семейное' : 'Личное', block.startTime, `${block.durationMinutes} мин`].filter(Boolean).join(' · '); button.append(title,details); button.addEventListener('click', () => openPersonal(block));
      check.addEventListener('change', async () => { const previous = !!block.completedDate, done = check.checked; check.disabled = true; const changed = blocks.map(item => item.id === block.id ? { ...item, completedDate: done ? dateKey(localDate()) : null } : item); if (await updateDay(date,{ ...day, personalBlocks: changed })) render(); else { check.checked = previous; check.disabled = !editable; } });
      row.append(check,button); list.append(row);
    });
    $('day-override').value = day.typeOverride || ''; $('day-override').disabled = !editable; $('add-personal').disabled = !editable; $('restore-template').hidden = day.personalBlocks === null; $('restore-template').disabled = !editable;
  }
  $('day-override').addEventListener('change', async event => { const date = dateKey(selected), day = dayFor(date), value = event.target.value || null; if (![null,'workday','weekend'].includes(value)) { render(); return; } if (await updateDay(date,{ ...day, typeOverride: value })) render(); else event.target.value = day.typeOverride || ''; });
  $('add-personal').addEventListener('click', () => openPersonal(null));
  $('cancel-personal').addEventListener('click', () => $('personal-dialog').close());
  $('personal-reload').addEventListener('click', () => $('reload-plan').click());
  $('restore-template').addEventListener('click', async () => { const date = dateKey(selected), day = dayFor(date); if (day.personalBlocks !== null && confirm('Восстановить шаблон дня? Все личные правки этого дня будут заменены.')) { if (await updateDay(date,{ ...day, personalBlocks: null })) render(); } });
  $('delete-personal').addEventListener('click', async () => { if (!personalId || !confirm('Удалить это личное занятие?')) return; const date = dateKey(selected), day = dayFor(date); if (await updateDay(date,{ ...day, personalBlocks: blocksFor(selected).filter(block => block.id !== personalId) })) { $('personal-dialog').close(); render(); } });
  $('personal-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, title = form.elements.title.value.trim(), rawDuration = form.elements.durationMinutes.value, durationMinutes = Number(rawDuration), startTime = form.elements.startTime.value || null;
    if (!title || !rawDuration || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) { $('personal-error').textContent = 'Введите название и целую длительность от 1 до 1440 минут.'; return; }
    if (startTime !== null && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || Number(startTime.slice(0,2))*60 + Number(startTime.slice(3)) + durationMinutes > 1440)) { $('personal-error').textContent = 'Укажите время начала так, чтобы занятие закончилось не позднее полуночи.'; return; }
    const date = dateKey(selected), day = dayFor(date), blocks = blocksFor(selected), old = blocks.find(item => item.id === personalId), category = form.elements.category.value;
    if (!['personal','family'].includes(category)) { $('personal-error').textContent = 'Выберите вид занятия.'; return; }
    const block = { id: personalId || uid(), title, durationMinutes, startTime, category, completedDate: old?.completedDate || null };
    const updated = personalId ? blocks.map(item => item.id === personalId ? block : item) : [...blocks,block];
    if (await updateDay(date,{ ...day, personalBlocks: updated })) { $('personal-dialog').close(); render(); }
  });
  function exportBackup() {
    let raw; try { raw = localStorage.getItem(key); } catch (error) { storageUnavailable(); return; }
    try {
      const data = raw === null ? emptyPlan() : JSON.parse(raw);
      if (!validPlan(data)) throw new Error('invalid');
      const blob = new Blob([JSON.stringify(data,null,2)], { type:'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = `планировщик-${dateKey(localDate())}.json`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { showNotice('Не удалось сохранить копию: данные не читаются или хранилище недоступно.'); }
  }
  $('backup-export').addEventListener('click', exportBackup);
  $('backup-dialog-export').addEventListener('click', exportBackup);
  $('backup-import').addEventListener('click', () => $('backup-file').click());
  $('backup-file').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = ''; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!validPlan(data)) throw new Error('invalid');
      pendingBackup = data; $('backup-name').textContent = `Файл: ${file.name}`; $('backup-error').textContent = ''; $('backup-reload').hidden = true; $('backup-dialog').showModal();
    } catch (error) { pendingBackup = null; showNotice('Файл не подходит: проверьте формат, версию, даты и связанные записи. Текущий план не изменён.'); }
  });
  $('backup-cancel').addEventListener('click', () => { pendingBackup = null; $('backup-dialog').close(); });
  $('backup-dialog').addEventListener('cancel', () => { pendingBackup = null; });
  $('backup-reload').addEventListener('click', () => $('reload-plan').click());
  $('backup-confirm').addEventListener('click', async () => { if (pendingBackup && await savePlan(pendingBackup, true)) { pendingBackup = null; $('backup-dialog').close(); updateBackupControls(); render(); } });
  loadPlan();

  function render() {
    const year = selected.getFullYear(), month = selected.getMonth();
    monthTitle.textContent = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(selected);
    dayTitle.textContent = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(selected);
    dayTitle.dataset.selectedDay = dateKey(selected);
    dayType.textContent = isWeekend(selected) ? 'Выходной день' : 'Рабочий день';
    grid.replaceChildren();
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
    const days = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const date = new Date(year, month, day), key = dateKey(date);
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'date-button'; button.dataset.date = key;
      button.setAttribute('aria-label', new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(date));
      button.setAttribute('aria-pressed', String(key === dateKey(selected)));
      if (isWeekend(date)) button.classList.add('weekend');
      if (key === dateKey(selected)) button.classList.add('selected');
      if (key === todayKey) { button.classList.add('is-today'); button.setAttribute('aria-current', 'date'); }
      const number = document.createElement('span'); number.className = 'date-number'; number.textContent = day; button.append(number);
      if (key === todayKey) { const label = document.createElement('span'); label.className = 'today-label'; label.textContent = 'Сегодня'; button.append(label); }
      const entries = [];
      for (const t of plan.tasks) {
        if (t.kind === 'report' && t.deadline === key) entries.push({ t, deadline: true, done: !!t.submittedDate });
        if (t.plannedDate === key && (t.kind === 'task' || t.deadline !== key)) entries.push({ t, deadline: false, done: t.kind === 'task' ? t.status === 'done' : !!(t.preparedDate || t.submittedDate) });
      }
      const count = new Set(entries.map(entry => entry.t.id)).size + blocksFor(date).length;
      if (count) { const summary = document.createElement('span'); summary.className = 'calendar-count'; summary.dataset.count = count; const last = count % 10, lastTwo = count % 100; const word = lastTwo >= 11 && lastTwo <= 14 ? 'дел' : last === 1 ? 'дело' : last >= 2 && last <= 4 ? 'дела' : 'дел'; summary.textContent = `${count} ${word}`; button.append(summary); button.setAttribute('aria-label', `${button.getAttribute('aria-label')}. Всего дел: ${count}`); }
      const warnings = new Set(entries.flatMap(({t}) => t.kind === 'report' ? reportWarnings(t) : []));
      for (const warning of warnings) { const alert = document.createElement('span'); alert.className = 'calendar-warning'; alert.textContent = warning; button.append(alert); button.setAttribute('aria-label', `${button.getAttribute('aria-label')}. ${warning}`); }
      button.addEventListener('click', () => { selected = date; render(); grid.querySelector(`[data-date="${key}"]`).focus(); });
      button.addEventListener('dragover', event => { if (draggingId && editable) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; button.classList.add('drop-target'); } });
      button.addEventListener('dragleave', event => { if (!button.contains(event.relatedTarget)) button.classList.remove('drop-target'); });
      button.addEventListener('drop', event => { if (!draggingId) return; event.preventDefault(); button.classList.remove('drop-target'); const id = draggingId; draggingId = null; moveByDrag(id,key); });
      grid.append(button);
    }
    renderTasks();
    renderPersonal();
  }
  function changeMonth(delta) { selected = new Date(selected.getFullYear(), selected.getMonth() + delta, 1); render(); }
  function changeDay(delta) { selected = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + delta); render(); }
  function goToday() { selected = localDate(); todayKey = dateKey(selected); render(); scheduleRefresh(); }
  document.getElementById('previous').addEventListener('click', () => changeMonth(-1));
  document.getElementById('next').addEventListener('click', () => changeMonth(1));
  document.getElementById('today').addEventListener('click', goToday);
  document.getElementById('previous-day').addEventListener('click', () => changeDay(-1));
  document.getElementById('next-day').addEventListener('click', () => changeDay(1));
  document.getElementById('mobile-today').addEventListener('click', goToday);
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    refreshTimer = setTimeout(refreshToday, Math.min(midnight - now + 50, 2147483647));
  }
  function refreshToday() { const current = dateKey(localDate()); if (current !== todayKey) { if ($('transfer-date').value === todayKey) $('transfer-date').value = current; todayKey = current; render(); if ($('report-dialog').open && reportId) { const report = plan.tasks.find(t => t.id === reportId); if (report) $('report-warnings').textContent = reportWarnings(report).join(' · '); } } scheduleRefresh(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  window.addEventListener('focus', refreshToday);
  render(); scheduleRefresh();
})();
