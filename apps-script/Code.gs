/**
 * 겨울방학 할 일 노트 — Google Sheets 공유 데이터용 Apps Script
 *
 * 사용법(짧게):
 *   1) 스프레드시트를 연다.  (탭: days, config)
 *   2) 확장 프로그램 → Apps Script → 이 파일 내용 전체를 붙여넣고 저장(💾).
 *   3) 오른쪽 위 [배포] → [새 배포] → 유형 ⚙ [웹 앱]
 *        - 다음 사용자로 실행: 나
 *        - 액세스 권한: 모든 사용자
 *      → [배포] → 권한 승인 → 웹 앱 URL(…/exec) 복사.
 *   4) 노트 앱의 [엄마 모드] → [시트 연결 설정]에 그 URL을 붙여넣고 [저장하고 연결].
 *
 * 시트 구조
 *   days   : date | weather | todos_json | books_json | thanks_json | parent_note | parent_stamp | updated_at
 *   config : key | value   (parent_pin = 보호자 PIN 기본 1234, note_title = 노트 제목)
 *
 * API
 *   GET  ?action=ping
 *   GET  ?action=get&date=YYYY-MM-DD
 *   GET  ?action=summary&month=YYYY-MM
 *   GET  &callback=함수명  → JSONP로 응답(브라우저 CORS 없이 읽기용)
 *   POST body(JSON, text/plain): { action:'saveDay', date, weather, todos, books, thanks, updated_at, parent_note?, parent_stamp?, pin? }
 *                                { action:'verifyPin', pin }
 */

// 시트의 [확장 프로그램 → Apps Script]로 열면 비워 두어도 돼요(현재 스프레드시트를 자동으로 사용).
// 따로 만든 스크립트에서 쓰려면 공유 데이터 스프레드시트의 ID를 여기에 붙여넣으세요.
const SPREADSHEET_ID = '';

const SHEET_DAYS = 'days';
const SHEET_CONFIG = 'config';
const HEADERS_DAYS = ['date', 'weather', 'todos_json', 'books_json', 'thanks_json', 'parent_note', 'parent_stamp', 'updated_at'];
const CONFIG_DEFAULTS = { parent_pin: '1234', note_title: '겨울방학 할 일 노트' };
const WEATHERS = ['', 'sunny', 'partly', 'cloudy', 'rain', 'snow'];
const STAMPS = ['', 'great', 'best', 'love'];
const MAX_TODOS = 8;
const MAX_BOOKS = 3;
const MAX_THANKS = 2;

/* ===================== 웹 앱 진입점 ===================== */

function doGet(e) {
  const p = (e && e.parameter) || {};
  const callback = isValidCallback_(p.callback) ? p.callback : null;
  let result;
  try {
    const action = String(p.action || 'ping');
    if (action === 'ping') {
      result = { ok: true, action: 'ping', time: new Date().toISOString(), note_title: getConfig_().note_title };
    } else if (action === 'get') {
      result = handleGet_(String(p.date || ''));
    } else if (action === 'summary') {
      result = handleSummary_(String(p.month || ''));
    } else if (action === 'verifyPin') {
      result = { ok: true, valid: String(p.pin || '') === String(getConfig_().parent_pin) };
    } else {
      result = { ok: false, error: 'unknown_action' };
    }
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err) };
  }
  return output_(result, callback);
}

function doPost(e) {
  let payload = {};
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return output_({ ok: false, error: 'invalid_json' });
  }
  let result;
  try {
    const action = String(payload.action || '');
    if (action === 'saveDay') {
      result = handleSaveDay_(payload);
    } else if (action === 'verifyPin') {
      const cfg = getConfig_();
      result = {
        ok: true,
        valid: String(payload.pin || '') === String(cfg.parent_pin),
        config: { note_title: cfg.note_title }
      };
    } else {
      result = { ok: false, error: 'unknown_action' };
    }
  } catch (err) {
    result = { ok: false, error: String((err && err.message) || err) };
  }
  return output_(result);
}

/* 한 번 실행해서 탭·헤더·기본값을 정리하고 싶을 때 편집기에서 직접 실행 */
function setupSheets() {
  getDaysSheet_();
  const cfgSheet = getConfigSheet_();
  getSpreadsheet_();
  // config 기본값 채우기(비어 있는 항목만)
  const cfg = getConfig_();
  const existing = cfgSheet.getDataRange().getValues();
  const keys = {};
  for (let i = 1; i < existing.length; i++) keys[String(existing[i][0] || '').trim()] = i + 1;
  Object.keys(CONFIG_DEFAULTS).forEach(function (k) {
    if (!keys[k]) cfgSheet.appendRow([k, CONFIG_DEFAULTS[k]]);
  });
  return { ok: true, note_title: cfg.note_title };
}

/* ===================== 응답 ===================== */

function output_(obj, callback) {
  const json = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function isValidCallback_(cb) {
  return typeof cb === 'string' && /^[A-Za-z_$][A-Za-z0-9_$.]{0,60}$/.test(cb);
}

/* ===================== 시트 읽기/쓰기 ===================== */

function getSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  throw new Error('스프레드시트를 찾을 수 없어요. 시트의 [확장 프로그램 → Apps Script]에서 열었는지 확인해 주세요.');
}

function getDaysSheet_() {
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(SHEET_DAYS);
  if (!sheet) sheet = ss.insertSheet(SHEET_DAYS);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS_DAYS.length).setValues([HEADERS_DAYS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getConfigSheet_() {
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(SHEET_CONFIG);
  if (!sheet) sheet = ss.insertSheet(SHEET_CONFIG);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, 2).setValues([['key', 'value']]);
    Object.keys(CONFIG_DEFAULTS).forEach(function (k) {
      sheet.appendRow([k, CONFIG_DEFAULTS[k]]);
    });
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getConfig_() {
  const cfg = Object.assign({}, CONFIG_DEFAULTS);
  try {
    const sheet = getSpreadsheet_().getSheetByName(SHEET_CONFIG);
    if (!sheet || sheet.getLastRow() < 2) return cfg;
    const values = sheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      const k = String(values[i][0] || '').trim();
      if (!k) continue;
      let v = values[i][1];
      if (v === null || v === undefined) v = '';
      cfg[k] = String(v).trim();
    }
  } catch (err) { /* 기본값 사용 */ }
  if (!cfg.parent_pin) cfg.parent_pin = CONFIG_DEFAULTS.parent_pin;
  if (!cfg.note_title) cfg.note_title = CONFIG_DEFAULTS.note_title;
  return cfg;
}

function findRow_(sheet, date) {
  const last = sheet.getLastRow();
  if (last < 2) return -1;
  const values = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (normalizeDateCell_(values[i][0]) === date) return i + 2; // 1-based 행 번호
  }
  return -1;
}

function normalizeDateCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}

function rowToDay_(row) {
  return {
    weather: pickWeather_(row[1], ''),
    todos: sanitizeTodos_(parseJson_(row[2], [])),
    books: sanitizeBooks_(parseJson_(row[3], [])),
    thanks: sanitizeThanks_(parseJson_(row[4], [])),
    parent_note: sanitizeText_(row[5], 80),
    parent_stamp: pickStamp_(row[6]),
    updated_at: sanitizeText_(row[7], 40) || null
  };
}

function parseJson_(v, fallback) {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch (err) { return fallback; }
}

/* ===================== GET 처리 ===================== */

function handleGet_(date) {
  if (!isValidDateStr_(date)) return { ok: false, error: 'invalid_date' };
  const sheet = getDaysSheet_();
  const cfg = getConfig_();
  const config = { note_title: cfg.note_title };
  const rowIndex = findRow_(sheet, date);
  if (rowIndex < 0) return { ok: true, date: date, data: null, config: config };
  const row = sheet.getRange(rowIndex, 1, 1, HEADERS_DAYS.length).getValues()[0];
  return { ok: true, date: date, data: rowToDay_(row), config: config };
}

function handleSummary_(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: 'invalid_month' };
  const sheet = getDaysSheet_();
  const last = sheet.getLastRow();
  const days = {};
  if (last >= 2) {
    const rows = sheet.getRange(2, 1, last - 1, HEADERS_DAYS.length).getValues();
    for (let i = 0; i < rows.length; i++) {
      const date = normalizeDateCell_(rows[i][0]);
      if (!date || date.indexOf(month) !== 0) continue;
      const todos = sanitizeTodos_(parseJson_(rows[i][2], []));
      const total = todos.length;
      let done = 0;
      for (let j = 0; j < todos.length; j++) if (todos[j].done) done++;
      days[date] = {
        total: total,
        done: done,
        allDone: total > 0 && done === total,
        weather: pickWeather_(rows[i][1], ''),
        stamp: pickStamp_(rows[i][6])
      };
    }
  }
  return { ok: true, month: month, days: days };
}

/* ===================== POST: 하루 저장 ===================== */

function handleSaveDay_(p) {
  const date = String(p.date || '');
  if (!isValidDateStr_(date)) return { ok: false, error: 'invalid_date' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getDaysSheet_();
    const cfg = getConfig_();
    const rowIndex = findRow_(sheet, date);
    const existing = rowIndex > 0
      ? rowToDay_(sheet.getRange(rowIndex, 1, 1, HEADERS_DAYS.length).getValues()[0])
      : null;

    const pinOk = p.pin !== undefined && p.pin !== null && String(p.pin) === String(cfg.parent_pin);

    // 아이 기기(보호자 필드 미전송)는 기존 보호자 필드를 그대로 둔다.
    const day = {
      weather: pickWeather_(p.weather !== undefined ? p.weather : (existing ? existing.weather : ''), existing ? existing.weather : ''),
      todos: sanitizeTodos_(p.todos !== undefined ? p.todos : (existing ? existing.todos : [])),
      books: sanitizeBooks_(p.books !== undefined ? p.books : (existing ? existing.books : [])),
      thanks: sanitizeThanks_(p.thanks !== undefined ? p.thanks : (existing ? existing.thanks : [])),
      parent_note: existing ? existing.parent_note : '',
      parent_stamp: existing ? existing.parent_stamp : ''
    };

    let parentLocked = false;
    const wantsParent = ('parent_note' in p) || ('parent_stamp' in p);
    if (wantsParent) {
      if (pinOk) {
        if ('parent_note' in p) day.parent_note = sanitizeText_(p.parent_note, 80);
        if ('parent_stamp' in p) day.parent_stamp = pickStamp_(p.parent_stamp);
      } else {
        parentLocked = true;
      }
    }

    const updatedAt = sanitizeText_(p.updated_at || new Date().toISOString(), 40);
    const row = [
      date,
      day.weather,
      JSON.stringify(day.todos),
      JSON.stringify(day.books),
      JSON.stringify(day.thanks),
      day.parent_note,
      day.parent_stamp,
      updatedAt
    ];

    if (rowIndex > 0) {
      sheet.getRange(rowIndex, 1).setNumberFormat('@');
      sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);
    } else {
      const nextRow = sheet.getLastRow() + 1;
      sheet.getRange(nextRow, 1).setNumberFormat('@');
      sheet.getRange(nextRow, 1, 1, row.length).setValues([row]);
    }

    return {
      ok: true,
      date: date,
      updated_at: updatedAt,
      parentLocked: parentLocked,
      data: {
        weather: day.weather,
        todos: day.todos,
        books: day.books,
        thanks: day.thanks,
        parent_note: day.parent_note,
        parent_stamp: day.parent_stamp,
        updated_at: updatedAt
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/* ===================== 정리 함수 ===================== */

function isValidDateStr_(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const parts = s.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.getFullYear() === parts[0] && d.getMonth() === parts[1] - 1 && d.getDate() === parts[2];
}

function sanitizeText_(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max || 60);
}

function pickWeather_(v, fallback) {
  const s = String(v == null ? '' : v);
  return WEATHERS.indexOf(s) >= 0 ? s : (fallback || '');
}

function pickStamp_(v) {
  const s = String(v == null ? '' : v);
  return STAMPS.indexOf(s) >= 0 ? s : '';
}

function sanitizeTodos_(raw) {
  let list = raw;
  if (typeof list === 'string') list = parseJson_(list, []);
  if (!Array.isArray(list)) return [];
  const out = [];
  for (let i = 0; i < list.length && out.length < MAX_TODOS; i++) {
    const t = list[i];
    if (typeof t === 'string') {
      out.push({ id: 't' + (i + 1), text: sanitizeText_(t, 60), done: false });
      continue;
    }
    if (!t || typeof t !== 'object') continue;
    const id = sanitizeText_(t.id, 40) || ('t' + (i + 1));
    out.push({ id: id, text: sanitizeText_(t.text, 60), done: !!t.done });
  }
  return out;
}

function sanitizeBooks_(raw) {
  let list = raw;
  if (typeof list === 'string') list = parseJson_(list, []);
  if (!Array.isArray(list)) list = [];
  const out = [];
  for (let i = 0; i < MAX_BOOKS; i++) {
    const b = list[i] && typeof list[i] === 'object' ? list[i] : {};
    out.push({ title: sanitizeText_(b.title, 60), done: !!b.done });
  }
  return out;
}

function sanitizeThanks_(raw) {
  let list = raw;
  if (typeof list === 'string') list = parseJson_(list, []);
  if (!Array.isArray(list)) list = [];
  const out = [];
  for (let i = 0; i < MAX_THANKS; i++) {
    out.push(sanitizeText_(list[i], 80));
  }
  return out;
}
