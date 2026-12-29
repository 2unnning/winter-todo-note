/* 겨울방학 할 일 노트 — 앱 로직
 * 저장: 기본은 localStorage(체험 모드), 엄마 모드에서 Apps Script 웹 앱 URL을 연결하면 Google Sheets와 동기화.
 */
(() => {
  'use strict';

  /* ---------- 상수 ---------- */
  const LS = {
    api: 'wtn_api_url',
    pin: 'wtn_local_pin',
    days: 'wtn_days_v1',
    unsynced: 'wtn_unsynced_v1',
  };
  const DEFAULT_PIN = '1234';
  const DEFAULT_TITLE = '겨울방학 할 일 노트';
  const DEFAULT_TODOS = ['책 읽기 20분', '줄넘기 100개', '그림일기 쓰기', '내 방 정리하기', '오늘 배운 것 복습'];
  const WEATHER_KEYS = ['sunny', 'partly', 'cloudy', 'rain', 'snow'];
  const STAMPS = { great: '참 잘했어요', best: '최고야', love: '사랑해' };
  const STAMP_TOP = { great: '★ ★ ★', best: '★ ★ ★', love: '♥ ♥ ♥' };
  const MAX_TODOS = 8;
  const WEEKDAY_FULL = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const API_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(\?.*)?$/;

  /* ---------- 상태 ---------- */
  const state = {
    apiUrl: '',
    localPin: DEFAULT_PIN,
    noteTitle: DEFAULT_TITLE,
    days: {},
    unsynced: new Set(),
    summaries: {},
    date: '',
    calMonth: '',
    mode: 'kid',
    sessionPin: null,
    connOk: null,
    lastSync: null,
    saveStateKind: 'saved',
  };
  const saveTimers = {};
  const pinState = { entered: '', busy: false };
  let uidCounter = 0;
  let toastTimer = null;
  let lastPullAt = 0;

  const $ = (id) => document.getElementById(id);

  /* ---------- 날짜 도우미 ---------- */
  const pad2 = (n) => String(n).padStart(2, '0');
  const toDateStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const fromDateStr = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const todayStr = () => toDateStr(new Date());
  const addDays = (s, n) => {
    const d = fromDateStr(s);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  };
  const isValidDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(fromDateStr(s).getTime());

  /* ---------- 작은 도우미 ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const makeId = () => {
    uidCounter += 1;
    return 't' + Date.now().toString(36) + uidCounter.toString(36) + Math.random().toString(36).slice(2, 5);
  };

  /* ---------- 하루 데이터 ---------- */
  function defaultTodos() {
    // 기본 5칸은 날짜가 바뀌어도 같은 id를 써서, 화면에 그린 칸과 저장할 날의 칸이 정확히 이어지게 한다.
    return DEFAULT_TODOS.map((text, i) => ({ id: 'd' + (i + 1), text, done: false }));
  }
  function blankDay() {
    return {
      weather: '',
      todos: defaultTodos(),
      books: [{ title: '', done: false }, { title: '', done: false }, { title: '', done: false }],
      thanks: ['', ''],
      parent_note: '',
      parent_stamp: '',
      updated_at: null,
    };
  }
  function normalizeDay(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const rawTodos = Array.isArray(d.todos) ? d.todos : [];
    const todos = rawTodos.slice(0, MAX_TODOS).map((t) => {
      if (typeof t === 'string') return { id: makeId(), text: t, done: false };
      const o = t && typeof t === 'object' ? t : {};
      return { id: String(o.id || makeId()), text: String(o.text || ''), done: !!o.done };
    });
    const books = [0, 1, 2].map((i) => {
      const b = Array.isArray(d.books) ? d.books[i] : null;
      const o = b && typeof b === 'object' ? b : {};
      return { title: String(o.title || ''), done: !!o.done };
    });
    const thanks = [0, 1].map((i) => String(Array.isArray(d.thanks) && d.thanks[i] != null ? d.thanks[i] : ''));
    return {
      weather: WEATHER_KEYS.includes(d.weather) ? d.weather : '',
      todos,
      books,
      thanks,
      parent_note: String(d.parent_note || ''),
      parent_stamp: STAMPS[d.parent_stamp] ? d.parent_stamp : '',
      updated_at: d.updated_at ? String(d.updated_at) : null,
    };
  }
  function peekDay(date) {
    return state.days[date] || blankDay();
  }
  function ensureDay(date) {
    if (!state.days[date]) state.days[date] = blankDay();
    return state.days[date];
  }
  function daySummary(day) {
    const total = day.todos.length;
    const done = day.todos.filter((t) => t.done).length;
    return { total, done, allDone: total > 0 && done === total };
  }

  /* ---------- 로컬 저장 ---------- */
  function loadLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS.days) || '{}');
      state.days = {};
      Object.keys(raw).forEach((k) => {
        if (isValidDateStr(k)) state.days[k] = normalizeDay(raw[k]);
      });
    } catch (e) {
      state.days = {};
    }
    try {
      state.unsynced = new Set(JSON.parse(localStorage.getItem(LS.unsynced) || '[]'));
    } catch (e) {
      state.unsynced = new Set();
    }
  }
  function saveLocal() {
    try {
      localStorage.setItem(LS.days, JSON.stringify(state.days));
      localStorage.setItem(LS.unsynced, JSON.stringify(Array.from(state.unsynced)));
    } catch (e) { /* 저장 공간이 막혀도 화면은 계속 동작 */ }
  }

  /* ---------- 스티커판 요약 ---------- */
  function computeMonthSummary(month) {
    const out = {};
    Object.keys(state.days).forEach((date) => {
      if (date.slice(0, 7) === month) out[date] = daySummary(state.days[date]);
    });
    return out;
  }
  function getMonthCells(month) {
    const cells = {};
    if (state.apiUrl && state.summaries[month]) Object.assign(cells, state.summaries[month]);
    const local = computeMonthSummary(month);
    Object.keys(local).forEach((date) => {
      if (!state.apiUrl || state.unsynced.has(date) || !cells[date]) cells[date] = local[date];
    });
    return cells;
  }

  /* ---------- 시트(Apps Script) 통신 ---------- */
  function jsonpGet(params, endpoint) {
    return new Promise((resolve, reject) => {
      const base = endpoint || state.apiUrl;
      if (!base) { reject(new Error('no_api')); return; }
      let url;
      try { url = new URL(base); } catch (e) { reject(new Error('bad_url')); return; }
      Object.keys(params).forEach((k) => url.searchParams.set(k, params[k]));
      const cb = 'wtnCb_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      url.searchParams.set('callback', cb);
      const script = document.createElement('script');
      let done = false;
      const timer = setTimeout(() => finish(new Error('timeout')), 15000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(err, data) {
        if (done) return;
        done = true;
        cleanup();
        if (err) reject(err); else resolve(data);
      }
      window[cb] = (data) => finish(null, data);
      script.onerror = () => finish(new Error('network'));
      script.src = url.toString();
      document.head.appendChild(script);
    });
  }
  async function apiPost(payload) {
    const res = await fetch(state.apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { throw new Error('bad_response'); }
  }
  async function pingApi(endpoint) {
    try {
      const res = await jsonpGet({ action: 'ping' }, endpoint);
      return !!(res && res.ok);
    } catch (e) {
      return false;
    }
  }

  /* ---------- 저장 흐름 ---------- */
  function setSaveState(kind) {
    state.saveStateKind = kind;
    const el = $('saveState');
    if (!el) return;
    el.classList.remove('saving', 'error');
    if (!state.apiUrl) { el.textContent = '이 기기에 저장됨'; return; }
    if (kind === 'saving') { el.textContent = '저장 중…'; el.classList.add('saving'); }
    else if (kind === 'error') { el.textContent = '저장 실패 · 다시 시도'; el.classList.add('error'); }
    else { el.textContent = '저장됨 ✓'; }
  }

  function queueSave(date, opts = {}) {
    const day = state.days[date];
    if (!day) return;
    day.updated_at = new Date().toISOString();
    saveLocal();
    if (!state.apiUrl) { setSaveState('saved'); return; }
    state.unsynced.add(date);
    saveLocal();
    setSaveState('saving');
    const delay = opts.text ? 900 : 350;
    clearTimeout(saveTimers[date]);
    saveTimers[date] = setTimeout(() => {
      delete saveTimers[date];
      saveDay(date);
    }, delay);
  }

  function flushSaveTimers() {
    Object.keys(saveTimers).forEach((date) => {
      clearTimeout(saveTimers[date]);
      delete saveTimers[date];
      saveDay(date);
    });
  }

  async function saveDay(date) {
    const day = state.days[date];
    if (!day) return;
    saveLocal();
    if (!state.apiUrl) { setSaveState('saved'); return; }
    setSaveState('saving');
    const payload = {
      action: 'saveDay',
      date,
      weather: day.weather,
      todos: day.todos.map((t) => ({ id: String(t.id), text: String(t.text), done: !!t.done })),
      books: day.books.map((b) => ({ title: String(b.title), done: !!b.done })),
      thanks: day.thanks.map((s) => String(s)),
      updated_at: day.updated_at || new Date().toISOString(),
    };
    if (state.mode === 'mom') {
      payload.parent_note = day.parent_note;
      payload.parent_stamp = day.parent_stamp;
      if (state.sessionPin) payload.pin = state.sessionPin;
    }
    try {
      const res = await apiPost(payload);
      if (!res || !res.ok) throw new Error((res && res.error) || 'save_failed');
      state.unsynced.delete(date);
      state.lastSync = new Date();
      state.connOk = true;
      const month = date.slice(0, 7);
      if (!state.summaries[month]) state.summaries[month] = {};
      state.summaries[month][date] = daySummary(state.days[date]);
      if (res.parentLocked) {
        // 보호자 필드는 시트의 PIN과 달라 저장되지 않음 → 시트 값으로 되돌림
        if (res.data) {
          day.parent_note = String(res.data.parent_note || '');
          day.parent_stamp = STAMPS[res.data.parent_stamp] ? res.data.parent_stamp : '';
          saveLocal();
          renderParent(false);
        }
        showToast('보호자 확인은 시트 PIN과 달라 저장되지 않았어요. PIN을 확인해 주세요.', 3400);
      }
      saveLocal();
      if (Object.keys(saveTimers).length === 0) setSaveState('saved');
      renderHeader();
      renderCalendar();
      renderFooter();
    } catch (err) {
      state.lastSyncError = true;
      state.connOk = false;
      setSaveState('error');
      renderHeader();
    }
  }

  async function pullDay(date, opts = {}) {
    if (!state.apiUrl) return false;
    try {
      lastPullAt = Date.now();
      const res = await jsonpGet({ action: 'get', date });
      if (!res || !res.ok) throw new Error((res && res.error) || 'get_failed');
      state.lastSync = new Date();
      state.connOk = true;
      if (res.config && res.config.note_title) state.noteTitle = String(res.config.note_title);
      const remote = res.data ? normalizeDay(res.data) : null;
      const local = state.days[date];
      if (remote) {
        const localNewer = local && state.unsynced.has(date) && String(local.updated_at || '') > String(remote.updated_at || '');
        if (localNewer) {
          saveDay(date);
          return true;
        }
        state.days[date] = remote;
        state.unsynced.delete(date);
        saveLocal();
        const month = date.slice(0, 7);
        if (state.summaries[month]) state.summaries[month][date] = daySummary(remote);
      } else if (local && local.updated_at && state.unsynced.has(date)) {
        saveDay(date);
      }
      renderAll();
      return true;
    } catch (err) {
      state.connOk = false;
      renderHeader();
      if (opts.toast) showToast('시트에 연결하지 못했어요. 주소와 배포 설정을 확인해 주세요.', 3200);
      return false;
    }
  }

  async function pullSummary(month, opts = {}) {
    if (!state.apiUrl) return false;
    try {
      const res = await jsonpGet({ action: 'summary', month });
      if (!res || !res.ok) throw new Error('summary_failed');
      state.summaries[month] = res.days || {};
      state.connOk = true;
      renderHeader();
      renderCalendar();
      return true;
    } catch (err) {
      state.connOk = false;
      renderHeader();
      if (opts.toast) showToast('스티커판을 불러오지 못했어요.', 2600);
      return false;
    }
  }

  /* ---------- 렌더링 ---------- */
  function renderHeader() {
    const title = state.noteTitle || DEFAULT_TITLE;
    $('noteTitle').textContent = title;
    document.title = title;
    const badge = $('connBadge');
    badge.classList.remove('badge-trial', 'badge-online');
    if (!state.apiUrl) {
      badge.classList.add('badge-trial');
      badge.textContent = '체험 모드 · 시트 연결 전';
    } else if (state.connOk === false) {
      badge.classList.add('badge-trial');
      badge.textContent = '연결 확인 필요 · 주소 점검';
    } else {
      badge.classList.add('badge-online');
      badge.textContent = '시트 연결됨 · 함께 쓰는 중';
    }
    const kidBtn = $('kidModeBtn');
    const momBtn = $('momModeBtn');
    const isMom = state.mode === 'mom';
    kidBtn.classList.toggle('active', !isMom);
    kidBtn.setAttribute('aria-selected', String(!isMom));
    momBtn.classList.toggle('active', isMom);
    momBtn.setAttribute('aria-selected', String(isMom));
    momBtn.textContent = isMom ? '🔓 엄마 모드' : '🔒 엄마 모드';
    setSaveState(state.saveStateKind);
  }

  function renderDateBar() {
    const date = state.date;
    const d = fromDateStr(date);
    const isToday = date === todayStr();
    $('datePrefix').classList.toggle('hidden', !isToday);
    $('dateBig').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일`;
    const wd = $('weekdayChip');
    wd.textContent = WEEKDAY_FULL[d.getDay()];
    wd.classList.remove('sun', 'sat');
    if (d.getDay() === 0) wd.classList.add('sun');
    if (d.getDay() === 6) wd.classList.add('sat');
    $('backTodayBtn').classList.toggle('hidden', isToday);
  }

  function renderWeather() {
    const day = peekDay(state.date);
    document.querySelectorAll('#weatherChips .weather-chip').forEach((btn) => {
      const on = btn.dataset.weather === day.weather;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function updateTodoCount(day) {
    const s = daySummary(day);
    const el = $('todoCount');
    el.textContent = s.allDone ? `${s.done} / ${s.total} ⭐` : `${s.done} / ${s.total}`;
    el.classList.toggle('complete', s.allDone);
  }

  function renderTodos() {
    const day = peekDay(state.date);
    const list = $('todoList');
    const isMom = state.mode === 'mom';
    if (!day.todos.length) {
      list.innerHTML = '';
    } else if (!isMom) {
      list.innerHTML = day.todos.map((t) => `
        <li class="todo-row ${t.done ? 'done' : ''}" data-id="${esc(t.id)}">
          <button type="button" class="check-btn ${t.done ? 'done' : ''}" data-action="toggle-todo" aria-label="${t.done ? '체크 해제' : '완료 체크'}: ${esc(t.text || '할 일')}" aria-pressed="${t.done}"></button>
          <span class="todo-text">${esc(t.text || '할 일을 적어 주세요')}</span>
        </li>`).join('');
    } else {
      list.innerHTML = day.todos.map((t, i) => `
        <li class="todo-row ${t.done ? 'done' : ''}" data-id="${esc(t.id)}">
          <button type="button" class="check-btn ${t.done ? 'done' : ''}" data-action="toggle-todo" aria-label="완료 체크" aria-pressed="${t.done}"></button>
          <input class="todo-input" type="text" data-action="edit-todo" value="${esc(t.text)}" placeholder="할 일을 적어 주세요" maxlength="40" aria-label="할 일 ${i + 1}">
          <button type="button" class="row-del" data-action="delete-todo" aria-label="할 일 삭제">✕</button>
        </li>`).join('');
    }
    $('todoEmpty').classList.toggle('hidden', !(day.todos.length === 0 && !isMom));
    $('addTodoBtn').classList.toggle('hidden', !(isMom && day.todos.length < MAX_TODOS));
    updateTodoCount(day);
  }

  function renderBooks() {
    const day = peekDay(state.date);
    $('bookList').innerHTML = day.books.map((b, i) => `
      <div class="lined-row book-row ${b.done ? 'done' : ''}" data-idx="${i}">
        <input class="row-input book-input" type="text" data-action="edit-book" value="${esc(b.title)}" placeholder="책 제목 ${i + 1}" maxlength="50" aria-label="읽은 책 ${i + 1} 제목">
        <div class="book-check-wrap">
          <button type="button" class="circle-check ${b.done ? 'done' : ''}" data-action="toggle-book" aria-label="다 읽었어요" aria-pressed="${b.done}"></button>
          <span class="circle-cap">완독</span>
        </div>
      </div>`).join('');
  }

  function renderThanks() {
    const day = peekDay(state.date);
    $('thanksList').innerHTML = day.thanks.map((t, i) => `
      <div class="lined-row thanks-row" data-idx="${i}">
        <input class="row-input thanks-input" type="text" data-action="edit-thanks" value="${esc(t)}" placeholder="${i === 0 ? '고마웠던 일 1' : '고마웠던 일 2'}" maxlength="60" aria-label="고마운 일 ${i + 1}">
      </div>`).join('');
  }

  function stampHtml(k, small, extraClass) {
    if (!STAMPS[k]) return '';
    return `<span class="stamp stamp-${k}${small ? ' stamp-sm' : ''}${extraClass ? ' ' + extraClass : ''}"><span class="stamp-top">${STAMP_TOP[k]}</span><span class="stamp-text">${STAMPS[k]}</span><span class="stamp-bottom">보호자 확인</span></span>`;
  }

  function renderParent(animateStamp) {
    const day = peekDay(state.date);
    const area = $('parentArea');
    if (state.mode === 'kid') {
      area.innerHTML = `
        <div class="parent-note-box ${day.parent_note ? '' : 'empty'}">
          ${day.parent_note ? `<p class="parent-note-text">${esc(day.parent_note)}</p>` : `<p class="parent-note-hint">보호자가 한 줄 적어 줄 거예요 💌</p>`}
        </div>
        <div class="stamp-display">
          ${day.parent_stamp ? stampHtml(day.parent_stamp, false, animateStamp ? 'stamp-pop' : '') : `<p class="stamp-hint">보호자 도장을 기다리는 중…</p>`}
        </div>`;
    } else {
      area.innerHTML = `
        <label class="field-label" for="parentNoteInput">칭찬 한 줄</label>
        <input id="parentNoteInput" class="row-input parent-input" type="text" data-action="edit-parent-note" value="${esc(day.parent_note)}" placeholder="오늘 아이에게 한마디 (예: 책을 끝까지 읽었구나!)" maxlength="60">
        <p class="field-label">칭찬 도장 고르기 (하나만 찍혀요)</p>
        <div class="stamp-choices">
          ${Object.keys(STAMPS).map((k) => `
            <button type="button" class="stamp-choice ${day.parent_stamp === k ? 'selected' : ''}" data-action="pick-stamp" data-stamp="${k}" aria-pressed="${day.parent_stamp === k}">
              ${stampHtml(k, true)}
            </button>`).join('')}
        </div>`;
    }
  }

  function renderCalendar() {
    const month = state.calMonth;
    const [y, m] = month.split('-').map(Number);
    $('calMonthTitle').textContent = `${y}년 ${m}월`;
    const cells = getMonthCells(month);
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const today = todayStr();
    const parts = [];
    for (let i = 0; i < firstDow; i++) parts.push('<span class="cal-cell blank"></span>');
    let stars = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${y}-${pad2(m)}-${pad2(d)}`;
      const dow = new Date(y, m - 1, d).getDay();
      const cell = cells[date];
      const hasStar = !!(cell && cell.allDone);
      if (hasStar) stars += 1;
      const cls = ['cal-cell'];
      if (dow === 0) cls.push('sun');
      if (dow === 6) cls.push('sat');
      if (date === today) cls.push('today');
      if (hasStar) cls.push('has-star');
      if (date === state.date) cls.push('selected');
      const label = `${m}월 ${d}일${hasStar ? ', 별 스티커' : ''}`;
      parts.push(`<button type="button" class="${cls.join(' ')}" data-date="${date}" aria-label="${label}" aria-pressed="${date === state.date}"><span class="cal-num">${d}</span>${hasStar ? '<span class="cal-star">⭐</span>' : ''}</button>`);
    }
    while (parts.length % 7 !== 0) parts.push('<span class="cal-cell blank"></span>');
    $('calGrid').innerHTML = parts.join('');
    $('monthStarCount').textContent = `⭐ ${stars}개`;
  }

  function renderSettings() {
    const isMom = state.mode === 'mom';
    $('settingsSection').classList.toggle('hidden', !isMom);
    if (!isMom) return;
    const input = $('apiUrlInput');
    if (document.activeElement !== input) input.value = state.apiUrl || '';
    $('pinTrialBox').classList.toggle('hidden', !!state.apiUrl);
    const pinInput = $('localPinInput');
    if (document.activeElement !== pinInput) pinInput.value = state.localPin;
  }

  function renderFooter() {
    const el = $('lastSyncText');
    if (!state.apiUrl) {
      el.textContent = '체험 모드: 이 기기에만 저장돼요. 엄마 모드 → 시트 연결 설정에서 Google 시트와 이어 줄 수 있어요.';
      return;
    }
    if (state.lastSync) {
      const d = state.lastSync;
      el.textContent = `시트와 함께 쓰는 중 · 마지막 동기화 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    } else {
      el.textContent = '시트와 함께 쓰는 중';
    }
  }

  function renderAll() {
    renderHeader();
    renderDateBar();
    renderWeather();
    renderTodos();
    renderBooks();
    renderThanks();
    renderParent(false);
    renderCalendar();
    renderSettings();
    renderFooter();
  }

  /* ---------- 알림 · 축하 ---------- */
  function showToast(msg, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2600);
  }

  function celebrate() {
    const layer = $('confettiLayer');
    const emojis = ['⭐', '✨', '🎉', '💛', '🌟', '🎈'];
    for (let i = 0; i < 30; i++) {
      const s = document.createElement('span');
      s.className = 'confetti';
      s.textContent = emojis[Math.floor(Math.random() * emojis.length)];
      s.style.left = (6 + Math.random() * 88) + '%';
      s.style.fontSize = (16 + Math.random() * 18) + 'px';
      s.style.animationDuration = (1.7 + Math.random() * 1.3) + 's';
      s.style.animationDelay = (Math.random() * 0.3) + 's';
      s.style.setProperty('--drift', (Math.random() * 180 - 90) + 'px');
      layer.appendChild(s);
      setTimeout(() => s.remove(), 3600);
    }
    showToast('⭐ 오늘의 할 일을 모두 했어요! 참 잘했어요!', 3200);
  }

  /* ---------- 날짜 이동 ---------- */
  function setDate(date) {
    if (!isValidDateStr(date)) return;
    flushSaveTimers();
    const monthChanged = date.slice(0, 7) !== state.calMonth;
    state.date = date;
    state.calMonth = date.slice(0, 7);
    renderAll();
    if (state.apiUrl) {
      pullDay(date);
      if (monthChanged) pullSummary(state.calMonth);
    }
  }

  function shiftMonth(delta) {
    const [y, m] = state.calMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    state.calMonth = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    renderCalendar();
    if (state.apiUrl) pullSummary(state.calMonth);
  }

  /* ---------- PIN 모달 ---------- */
  function updatePinDots() {
    document.querySelectorAll('#pinDots span').forEach((dot, i) => {
      dot.classList.toggle('on', i < pinState.entered.length);
    });
  }

  function openPinModal() {
    pinState.entered = '';
    pinState.busy = false;
    const sub = state.apiUrl
      ? '시트 config 탭의 parent_pin 값이에요. (기본 1234)'
      : '처음 PIN은 1234예요. 엄마 모드에서 바꿀 수 있어요.';
    $('modalRoot').innerHTML = `
      <div class="modal-backdrop" data-modal="backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="pinModalTitle">
          <div class="modal-emoji" aria-hidden="true">🔐</div>
          <h3 id="pinModalTitle">보호자 PIN을 입력해 주세요</h3>
          <p class="modal-sub">${esc(sub)}</p>
          <div class="pin-dots" id="pinDots" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
          <p class="pin-error" id="pinError" role="alert"></p>
          <div class="pin-pad">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="pin-key" data-key="${n}">${n}</button>`).join('')}
            <button type="button" class="pin-key pin-key-ghost" data-key="cancel">취소</button>
            <button type="button" class="pin-key" data-key="0">0</button>
            <button type="button" class="pin-key pin-key-ghost" data-key="del" aria-label="지우기">⌫</button>
          </div>
        </div>
      </div>`;
    updatePinDots();
    document.addEventListener('keydown', onPinKeydown);
  }

  function closePinModal() {
    $('modalRoot').innerHTML = '';
    document.removeEventListener('keydown', onPinKeydown);
  }

  function onPinKeydown(e) {
    if (e.key === 'Escape') { closePinModal(); return; }
    if (/^[0-9]$/.test(e.key)) { pressPinKey(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { pressPinKey('del'); e.preventDefault(); }
  }

  function pressPinKey(key) {
    if (!document.querySelector('.modal-card') || pinState.busy) return;
    if (key === 'cancel') { closePinModal(); return; }
    if (key === 'del') { pinState.entered = pinState.entered.slice(0, -1); updatePinDots(); return; }
    if (!/^[0-9]$/.test(key)) return;
    if (pinState.entered.length >= 4) return;
    pinState.entered += key;
    updatePinDots();
    const err = $('pinError');
    if (err) err.textContent = '';
    if (pinState.entered.length === 4) setTimeout(submitPin, 140);
  }

  async function submitPin() {
    if (pinState.busy) return;
    pinState.busy = true;
    const pin = pinState.entered;
    let valid = false;
    let offline = false;
    if (state.apiUrl) {
      try {
        const res = await apiPost({ action: 'verifyPin', pin });
        valid = !!(res && res.valid);
        if (res && res.config && res.config.note_title) state.noteTitle = String(res.config.note_title);
      } catch (err) {
        offline = true;
        valid = pin === state.localPin;
      }
    } else {
      valid = pin === state.localPin;
    }
    pinState.busy = false;
    if (!document.querySelector('.modal-card')) return;
    if (valid) {
      state.mode = 'mom';
      state.sessionPin = pin;
      closePinModal();
      renderAll();
      showToast(offline ? '오프라인 확인으로 엄마 모드에 들어왔어요' : '엄마 모드로 바꿨어요 🔓');
    } else {
      pinState.entered = '';
      updatePinDots();
      const err = $('pinError');
      if (err) err.textContent = offline ? '시트에 연결하지 못했어요. 주소를 확인해 주세요.' : 'PIN이 맞지 않아요. 다시 입력해 주세요.';
      const card = document.querySelector('.modal-card');
      if (card) {
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
      }
    }
  }

  /* ---------- 이벤트 연결 ---------- */
  function bindEvents() {
    /* 날씨 */
    $('weatherChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.weather-chip');
      if (!btn) return;
      const day = ensureDay(state.date);
      const w = btn.dataset.weather;
      day.weather = day.weather === w ? '' : w;
      queueSave(state.date);
      renderWeather();
    });

    /* 할 일 */
    $('todoList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      const date = state.date;
      const day = ensureDay(date);
      const li = btn.closest('[data-id]');
      const id = li && li.dataset.id;
      const liIndex = li && li.parentNode ? Array.prototype.indexOf.call(li.parentNode.children, li) : -1;
      const findTodo = () => day.todos.find((x) => x.id === id) || (liIndex >= 0 ? day.todos[liIndex] : null);
      if (action === 'toggle-todo') {
        const t = findTodo();
        if (!t) return;
        t.done = !t.done;
        queueSave(date);
        renderTodos();
        renderCalendar();
        if (t.done && daySummary(day).allDone) celebrate();
      } else if (action === 'delete-todo') {
        if (day.todos.length <= 1) { showToast('할 일은 최소 1개는 남겨 두어요'); return; }
        const delTarget = findTodo();
        if (!delTarget) return;
        day.todos = day.todos.filter((x) => x !== delTarget);
        queueSave(date);
        renderTodos();
        renderCalendar();
      }
    });
    $('todoList').addEventListener('input', (e) => {
      const inp = e.target.closest('.todo-input');
      if (!inp) return;
      const li = inp.closest('[data-id]');
      const date = state.date;
      const day = ensureDay(date);
      const liIndex = li && li.parentNode ? Array.prototype.indexOf.call(li.parentNode.children, li) : -1;
      const t = day.todos.find((x) => x.id === (li && li.dataset.id)) || (liIndex >= 0 ? day.todos[liIndex] : null);
      if (!t) return;
      t.text = inp.value;
      queueSave(date, { text: true });
    });
    $('addTodoBtn').addEventListener('click', () => {
      const date = state.date;
      const day = ensureDay(date);
      if (day.todos.length >= MAX_TODOS) return;
      const t = { id: makeId(), text: '', done: false };
      day.todos.push(t);
      queueSave(date);
      renderTodos();
      const input = document.querySelector(`#todoList [data-id="${t.id}"] .todo-input`);
      if (input) {
        input.focus();
        input.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });

    /* 읽은 책 */
    $('bookList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="toggle-book"]');
      if (!btn) return;
      const row = btn.closest('[data-idx]');
      const i = Number(row.dataset.idx);
      const date = state.date;
      const day = ensureDay(date);
      if (!day.books[i]) return;
      day.books[i].done = !day.books[i].done;
      queueSave(date);
      btn.classList.toggle('done', day.books[i].done);
      btn.setAttribute('aria-pressed', String(day.books[i].done));
      row.classList.toggle('done', day.books[i].done);
    });
    $('bookList').addEventListener('input', (e) => {
      const inp = e.target.closest('.book-input');
      if (!inp) return;
      const i = Number(inp.closest('[data-idx]').dataset.idx);
      const day = ensureDay(state.date);
      if (!day.books[i]) return;
      day.books[i].title = inp.value;
      queueSave(state.date, { text: true });
    });

    /* 고맙습니다 */
    $('thanksList').addEventListener('input', (e) => {
      const inp = e.target.closest('.thanks-input');
      if (!inp) return;
      const i = Number(inp.closest('[data-idx]').dataset.idx);
      if (i < 0 || i > 1) return;
      const day = ensureDay(state.date);
      day.thanks[i] = inp.value;
      queueSave(state.date, { text: true });
    });

    /* 보호자 확인 */
    $('parentArea').addEventListener('input', (e) => {
      const inp = e.target.closest('[data-action="edit-parent-note"]');
      if (!inp || state.mode !== 'mom') return;
      const day = ensureDay(state.date);
      day.parent_note = inp.value;
      queueSave(state.date, { text: true });
    });
    $('parentArea').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="pick-stamp"]');
      if (!btn || state.mode !== 'mom') return;
      const date = state.date;
      const day = ensureDay(date);
      const k = btn.dataset.stamp;
      day.parent_stamp = day.parent_stamp === k ? '' : k;
      queueSave(date);
      renderParent(true);
    });

    /* 날짜 이동 */
    $('prevDayBtn').addEventListener('click', () => setDate(addDays(state.date, -1)));
    $('nextDayBtn').addEventListener('click', () => setDate(addDays(state.date, 1)));
    $('backTodayBtn').addEventListener('click', () => setDate(todayStr()));

    /* 스티커판 */
    $('calPrev').addEventListener('click', () => shiftMonth(-1));
    $('calNext').addEventListener('click', () => shiftMonth(1));
    $('calGrid').addEventListener('click', (e) => {
      const cell = e.target.closest('button[data-date]');
      if (!cell) return;
      setDate(cell.dataset.date);
    });

    /* 모드 전환 */
    $('kidModeBtn').addEventListener('click', () => {
      if (state.mode === 'kid') return;
      const hadStamp = !!peekDay(state.date).parent_stamp;
      state.mode = 'kid';
      state.sessionPin = null;
      renderAll();
      if (hadStamp) renderParent(true);
      showToast('아이 모드로 바꿨어요');
    });
    $('momModeBtn').addEventListener('click', () => {
      if (state.mode === 'mom') return;
      openPinModal();
    });

    /* PIN 모달 */
    $('modalRoot').addEventListener('click', (e) => {
      const key = e.target.closest('[data-key]');
      if (key) { pressPinKey(key.dataset.key); return; }
      if (e.target.matches('.modal-backdrop')) closePinModal();
    });

    /* 새로고침 */
    $('refreshBtn').addEventListener('click', async () => {
      const btn = $('refreshBtn');
      btn.classList.add('spinning');
      flushSaveTimers();
      try {
        if (!state.apiUrl) {
          showToast('체험 모드예요 — 이 기기에만 저장돼요');
          return;
        }
        const ok1 = await pullDay(state.date, { toast: true });
        const ok2 = await pullSummary(state.calMonth);
        if (ok1 && ok2) showToast('새로고침 완료! 최신 내용을 불러왔어요');
      } finally {
        setTimeout(() => btn.classList.remove('spinning'), 400);
      }
    });

    /* 저장 실패 시 다시 시도 */
    $('saveState').addEventListener('click', () => {
      if (state.saveStateKind !== 'error') return;
      const targets = new Set(Array.from(state.unsynced));
      if (!targets.size) targets.add(state.date);
      targets.forEach((d) => saveDay(d));
    });

    /* 시트 연결 설정 */
    $('saveApiBtn').addEventListener('click', async () => {
      const raw = $('apiUrlInput').value.trim();
      const status = $('apiStatus');
      status.classList.remove('err');
      if (!raw) {
        status.classList.add('err');
        status.textContent = '주소를 붙여넣어 주세요. 연결을 끊으려면 [연결 해제]를 눌러 주세요.';
        return;
      }
      if (!API_URL_RE.test(raw)) {
        status.classList.add('err');
        status.textContent = 'Apps Script 웹 앱 주소(https://script.google.com/macros/s/…/exec)를 붙여넣어 주세요.';
        return;
      }
      const changed = raw !== state.apiUrl;
      state.apiUrl = raw;
      localStorage.setItem(LS.api, raw);
      if (changed) {
        state.unsynced = new Set();
        state.summaries = {};
        saveLocal();
      }
      status.textContent = '연결을 확인하고 있어요…';
      const ok = await pingApi(raw);
      if (ok) {
        state.connOk = true;
        status.textContent = '연결 성공! 이제 엄마 폰과 아이 폰이 같은 노트를 봐요.';
        showToast('시트에 연결했어요!');
        await pullDay(state.date);
        await pullSummary(state.calMonth);
        renderAll();
      } else {
        state.connOk = false;
        state.lastSyncError = true;
        status.classList.add('err');
        status.textContent = '연결하지 못했어요. 웹 앱을 "모든 사용자" 액세스로 배포했는지 확인해 주세요.';
        renderAll();
      }
    });
    $('testApiBtn').addEventListener('click', async () => {
      const status = $('apiStatus');
      status.classList.remove('err');
      if (!state.apiUrl) {
        status.classList.add('err');
        status.textContent = '먼저 주소를 저장해 주세요.';
        return;
      }
      status.textContent = '연결을 확인하고 있어요…';
      try {
        const res = await jsonpGet({ action: 'ping' });
        if (!res || !res.ok) throw new Error('ping');
        state.connOk = true;
        status.textContent = `연결 성공! 노트 제목: ${res.note_title || state.noteTitle}`;
        renderHeader();
      } catch (err) {
        state.connOk = false;
        status.classList.add('err');
        status.textContent = '연결하지 못했어요. 배포 주소와 액세스 권한(모든 사용자)을 확인해 주세요.';
        renderHeader();
      }
    });
    $('clearApiBtn').addEventListener('click', () => {
      if (!state.apiUrl) { showToast('이미 체험 모드예요'); return; }
      state.apiUrl = '';
      localStorage.removeItem(LS.api);
      state.unsynced = new Set();
      state.summaries = {};
      state.connOk = null;
      state.lastSync = null;
      saveLocal();
      $('apiUrlInput').value = '';
      const status = $('apiStatus');
      status.classList.remove('err');
      status.textContent = '연결을 해제했어요. 이제 이 기기의 저장소만 써요.';
      showToast('시트 연결을 해제했어요');
      renderAll();
    });
    $('savePinBtn').addEventListener('click', () => {
      const inp = $('localPinInput');
      const v = inp.value.trim();
      if (!/^\d{4}$/.test(v)) {
        showToast('PIN은 숫자 4자리로 정해 주세요');
        inp.focus();
        return;
      }
      state.localPin = v;
      localStorage.setItem(LS.pin, v);
      showToast('보호자 PIN을 바꿨어요');
    });

    /* 다른 곳에 갔다가 돌아오면 최신 내용 확인 */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { flushSaveTimers(); return; }
      if (!state.apiUrl) return;
      if (Date.now() - lastPullAt < 15000) return;
      pullDay(state.date);
      pullSummary(state.calMonth);
    });
    window.addEventListener('pagehide', flushSaveTimers);
  }

  /* ---------- 시작 ---------- */
  function takeApiFromQuery() {
    try {
      const params = new URLSearchParams(location.search);
      const api = params.get('api');
      if (api && API_URL_RE.test(api)) {
        state.apiUrl = api;
        localStorage.setItem(LS.api, api);
        params.delete('api');
        const q = params.toString();
        history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
        return true;
      }
    } catch (e) { /* 무시 */ }
    return false;
  }

  function init() {
    state.apiUrl = localStorage.getItem(LS.api) || '';
    state.localPin = localStorage.getItem(LS.pin) || DEFAULT_PIN;
    loadLocal();
    const fromLink = takeApiFromQuery();
    state.date = todayStr();
    state.calMonth = state.date.slice(0, 7);
    state.mode = 'kid';
    bindEvents();
    renderAll();
    if (state.apiUrl) {
      if (fromLink) showToast('시트 연결 주소가 설정됐어요!', 3000);
      pullDay(state.date);
      pullSummary(state.calMonth);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
