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

  function render() {
    const year = selected.getFullYear(), month = selected.getMonth();
    monthTitle.textContent = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(selected);
    dayTitle.textContent = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }).format(selected);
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
      button.addEventListener('click', () => { selected = date; render(); grid.querySelector(`[data-date="${key}"]`).focus(); });
      grid.append(button);
    }
  }
  function changeMonth(delta) { selected = new Date(selected.getFullYear(), selected.getMonth() + delta, 1); render(); }
  document.getElementById('previous').addEventListener('click', () => changeMonth(-1));
  document.getElementById('next').addEventListener('click', () => changeMonth(1));
  document.getElementById('today').addEventListener('click', () => { selected = localDate(); todayKey = dateKey(selected); render(); scheduleRefresh(); });
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    refreshTimer = setTimeout(refreshToday, Math.min(midnight - now + 50, 2147483647));
  }
  function refreshToday() { const current = dateKey(localDate()); if (current !== todayKey) { todayKey = current; render(); } scheduleRefresh(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  window.addEventListener('focus', refreshToday);
  render(); scheduleRefresh();
})();
