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
  let plan = emptyPlan(), original = null, editable = false, busy = false, editingId = null;
  const $ = id => document.getElementById(id);
  const statusNames = { planned: 'Запланировано', in_progress: 'В работе', waiting: 'Жду данные', done: 'Готово' };
  const validDate = value => { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const [y,m,d] = value.split('-').map(Number); const dt = new Date(y,m-1,d); return y >= 100 && dt.getFullYear() === y && dt.getMonth() === m-1 && dt.getDate() === d; };
  const nonempty = s => typeof s === 'string' && !!s.trim();
  function validPlan(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.clients) || !Array.isArray(data.assignees) || !Array.isArray(data.tasks) || !data.days || typeof data.days !== 'object' || Array.isArray(data.days)) return false;
    const directory = list => list.every(x => x && nonempty(x.id) && nonempty(x.name)) && new Set(list.map(x => x.id)).size === list.length && new Set(list.map(x => x.name.trim().toLocaleLowerCase('ru'))).size === list.length;
    if (!directory(data.clients) || !directory(data.assignees) || new Set(data.tasks.map(x => x && x.id)).size !== data.tasks.length) return false;
    if (!data.tasks.every(t => t && nonempty(t.id) && nonempty(t.title) && validDate(t.plannedDate) && typeof t.note === 'string' && (t.clientId === null || data.clients.some(c => c.id === t.clientId)) && (t.assigneeId === null || data.assignees.some(c => c.id === t.assigneeId)) && (t.kind === 'task' ? Object.hasOwn(statusNames, t.status) && (t.status === 'done' ? validDate(t.completedDate) : t.completedDate === null) : t.kind === 'report' && validDate(t.deadline) && (t.preparedDate === null || validDate(t.preparedDate)) && (t.submittedDate === null || validDate(t.submittedDate))))) return false;
    return Object.entries(data.days).every(([date, day]) => validDate(date) && day && [null, 'workday', 'weekend'].includes(day.typeOverride) && (day.personalBlocks === null || Array.isArray(day.personalBlocks) && new Set(day.personalBlocks.map(x => x && x.id)).size === day.personalBlocks.length && day.personalBlocks.every(b => b && nonempty(b.id) && nonempty(b.title) && Number.isInteger(b.durationMinutes) && b.durationMinutes >= 1 && b.durationMinutes <= 1440 && (b.startTime === null || typeof b.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.startTime) && Number(b.startTime.slice(0,2))*60 + Number(b.startTime.slice(3)) + b.durationMinutes <= 1440))));
  }
  function showNotice(message, reload = false) { $('notice').textContent = message; $('notice').hidden = !message; $('reload-plan').hidden = !reload; $('dialog-reload').hidden = !reload; if ($('task-dialog').open) $('task-error').textContent = message; }
  function loadPlan() {
    try {
      const raw = localStorage.getItem(key), parsed = raw === null ? emptyPlan() : JSON.parse(raw);
      if (!validPlan(parsed)) throw new Error('invalid');
      original = raw; plan = parsed; editable = !!navigator.locks && typeof navigator.locks.request === 'function';
      showNotice(editable ? '' : 'Блокировка записи недоступна. План открыт только для просмотра.');
      return true;
    } catch (error) {
      editable = false;
      showNotice(error instanceof SyntaxError || error.message === 'invalid' ? 'Сохранённый план повреждён или имеет неподдерживаемый формат. Данные не изменены.' : 'Хранилище недоступно. План открыт только для просмотра.');
      return false;
    }
  }
  async function savePlan(next) {
    if (!editable || busy) return false;
    busy = true; let locked = false;
    try {
      return await navigator.locks.request('monthly-planner-v1-write', { mode: 'exclusive' }, async () => {
        locked = true;
        if (localStorage.getItem(key) !== original) { showNotice('План изменился в другой вкладке. Загрузите актуальные данные и повторите действие.', true); return false; }
        const raw = JSON.stringify(next); localStorage.setItem(key, raw); original = raw; plan = next; showNotice(''); return true;
      });
    } catch (error) { if (!locked) { editable = false; renderTasks(); } showNotice('Не удалось сохранить изменения: хранилище или блокировка недоступны. Прежний план сохранён.'); return false; }
    finally { busy = false; }
  }
  const uid = () => crypto.randomUUID();
  const ordered = list => [...list].sort((a,b) => (a.status === 'done') - (b.status === 'done') || a.title.localeCompare(b.title, 'ru'));
  const nameOf = (list, id) => list.find(x => x.id === id)?.name;
  const details = t => [statusNames[t.status], nameOf(plan.clients,t.clientId), nameOf(plan.assignees,t.assigneeId)].filter(Boolean).join(' · ');
  function makeTaskButton(t) { const button = document.createElement('button'); button.className = 'task-row'; button.type = 'button'; button.dataset.taskId = t.id; const title = document.createElement('strong'); title.textContent = t.title; const info = document.createElement('small'); info.textContent = details(t); button.append(title, info); button.addEventListener('click', () => openTask(t)); return button; }
  function renderTasks() {
    const dayTasks = $('day-tasks'); dayTasks.replaceChildren();
    const tasks = ordered(plan.tasks.filter(t => t.kind === 'task' && t.plannedDate === dateKey(selected)));
    if (!tasks.length) { const p = document.createElement('p'); p.textContent = 'На этот день пока ничего не запланировано.'; dayTasks.append(p); }
    tasks.forEach(t => dayTasks.append(makeTaskButton(t)));
    for (const type of ['clients','assignees']) { const list = $(`${type}-list`); list.replaceChildren(); [...plan[type]].sort((a,b) => a.name.localeCompare(b.name, 'ru')).forEach(item => { const li = document.createElement('li'); li.textContent = item.name; list.append(li); }); }
    const list = $('transfer-list'); list.replaceChildren();
    const overdue = plan.tasks.filter(t => t.kind === 'task' && t.status !== 'done' && t.plannedDate < todayKey).sort((a,b) => a.plannedDate.localeCompare(b.plannedDate) || a.title.localeCompare(b.title,'ru'));
    if (!overdue.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Нет задач для переноса.'; list.append(p); }
    overdue.forEach(t => { const label = document.createElement('label'); label.className = 'transfer-item'; const input = document.createElement('input'); input.type = 'checkbox'; input.value = t.id; input.name = 'task'; input.disabled = !editable; const text = document.createElement('span'); text.textContent = `${t.plannedDate} · ${t.title} · ${details(t)}`; label.append(input,text); list.append(label); });
    $('add-task').disabled = !editable;
    document.querySelectorAll('#clients-form input, #clients-form button, #assignees-form input, #assignees-form button, #transfer-form button, #transfer-date').forEach(el => el.disabled = !editable);
  }
  function openTask(task) {
    editingId = task?.id || null; const form = $('task-form'); form.reset();
    form.elements.title.value = task?.title || ''; form.elements.plannedDate.value = task?.plannedDate || (dateKey(selected) < dateKey(localDate()) ? dateKey(localDate()) : dateKey(selected)); form.elements.note.value = task?.note || ''; form.elements.status.value = task?.status || 'planned';
    for (const [field, type] of [['clientId','clients'],['assigneeId','assignees']]) { const select = form.elements[field]; select.replaceChildren(new Option('Не выбран', '')); [...plan[type]].sort((a,b) => a.name.localeCompare(b.name,'ru')).forEach(item => select.add(new Option(item.name,item.id))); select.value = task?.[field] || ''; }
    $('completed-date').textContent = task?.completedDate ? `Дата выполнения: ${task.completedDate}` : '';
    $('task-error').textContent = ''; $('delete-task').hidden = !task; $('delete-task').disabled = !editable; form.querySelector('[type=submit]').disabled = !editable; $('task-dialog').showModal();
  }
  $('add-task').addEventListener('click', () => openTask(null));
  $('cancel-task').addEventListener('click', () => $('task-dialog').close());
  $('task-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget, title = form.elements.title.value.trim(), plannedDate = form.elements.plannedDate.value, status = form.elements.status.value;
    if (!title || !validDate(plannedDate) || !Object.hasOwn(statusNames,status)) { $('task-error').textContent = 'Укажите название и действительную дату.'; return; }
    const old = plan.tasks.find(t => t.id === editingId);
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
  $('reload-plan').addEventListener('click', () => { const dirty = $('task-dialog').open || ['clients','assignees'].some(type => $(type + '-form').elements.name.value.trim()) || document.querySelector('#transfer-list input:checked'); if (dirty && !confirm('Отказаться от несохранённых изменений и загрузить актуальный план?')) return; if (loadPlan()) { if ($('task-dialog').open) $('task-dialog').close(); for (const type of ['clients','assignees']) $(type + '-form').reset(); render(); } });
  $('dialog-reload').addEventListener('click', () => $('reload-plan').click());
  loadPlan();

  function render() {
    const year = selected.getFullYear(), month = selected.getMonth();
    monthTitle.textContent = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(selected);
    dayTitle.textContent = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(selected);
    dayTitle.dataset.selectedDay = dateKey(selected);
    dayType.textContent = selected.getDay() === 0 || selected.getDay() === 6 ? 'Выходной день' : 'Рабочий день';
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
      if (date.getDay() === 0 || date.getDay() === 6) button.classList.add('weekend');
      if (key === dateKey(selected)) button.classList.add('selected');
      if (key === todayKey) { button.classList.add('is-today'); button.setAttribute('aria-current', 'date'); }
      const number = document.createElement('span'); number.className = 'date-number'; number.textContent = day; button.append(number);
      if (key === todayKey) { const label = document.createElement('span'); label.className = 'today-label'; label.textContent = 'Сегодня'; button.append(label); }
      const entries = ordered(plan.tasks.filter(t => t.kind === 'task' && t.plannedDate === key));
      entries.slice(0,3).forEach(t => { const line = document.createElement('span'); line.className = 'calendar-task'; line.textContent = `${t.title} · ${statusNames[t.status]}`; button.append(line); });
      if (entries.length > 3) { const more = document.createElement('span'); more.className = 'calendar-task'; more.textContent = `Ещё ${entries.length - 3}`; button.append(more); }
      button.addEventListener('click', () => { selected = date; render(); grid.querySelector(`[data-date="${key}"]`).focus(); });
      grid.append(button);
    }
    renderTasks();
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
  function refreshToday() { const current = dateKey(localDate()); if (current !== todayKey) { if ($('transfer-date').value === todayKey) $('transfer-date').value = current; todayKey = current; render(); } scheduleRefresh(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  window.addEventListener('focus', refreshToday);
  render(); scheduleRefresh();
})();
