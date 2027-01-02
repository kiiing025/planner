'use strict';
/* SemTrack — offline school planner.
   Privacy: everything you enter is stored in this browser's IndexedDB on this device only.
   The page's Content-Security-Policy blocks requests to any other website. */

const APP_VERSION = '1.21'; // keep the last number equal to CACHE in sw.js (semtrack-v21)

// ---------- small helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TASK_TYPES = ['Assignment', 'Activity', 'Quiz', 'Exam', 'Project', 'Reading', 'Other'];
const PRIORITIES = [['high', 'High'], ['med', 'Medium'], ['low', 'Low']];
const COLORS = ['#e11d48', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#475569'];
const DAY_MS = 864e5;

const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const parseLocal = s => {
  if (!s) return null;
  const [dp, tp = '00:00'] = s.split('T');
  const [y, m, d] = dp.split('-').map(Number);
  const [h, mi] = tp.split(':').map(Number);
  return new Date(y, m - 1, d, h || 0, mi || 0);
};
const toLocalInput = d => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtClock = d => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtHM = hm => { const [h, m] = hm.split(':').map(Number); return fmtClock(new Date(2000, 0, 1, h, m)); };
const minsOf = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d = new Date()) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / DAY_MS);
const fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : `${m}m`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtDate = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const opts = (list, sel) => list.map(v => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');

function fmtDue(d) {
  const now = new Date();
  if (d < now) {
    const h = (now - d) / 36e5;
    return h < 24 ? `Overdue · ${Math.max(1, Math.round(h))}h` : `Overdue · ${Math.round(h / 24)}d`;
  }
  const dd = dayDiff(d, now), t = fmtClock(d);
  if (dd === 0) return `Today · ${t}`;
  if (dd === 1) return `Tomorrow · ${t}`;
  if (dd < 7) return `${DAYS[d.getDay()]} · ${t}`;
  return `${fmtDate(d)} · ${t}`;
}

// ---------- storage (IndexedDB, on this device only) ----------
const DB = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('semtrack', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this._db = r.result; res(r.result); };
      r.onerror = () => rej(r.error);
    });
  },
  async get(k) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const q = db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  },
};

function defaultState() {
  const subjects = [
    { id: 's321', code: 'IT321', name: 'CAPSTONE Project and Research 1', color: '#e11d48', units: 3 },
    { id: 's322', code: 'IT322', name: 'Integrative Programming and Technologies', color: '#2563eb', units: 3 },
    { id: 's323', code: 'IT323', name: 'Applications Development and Emerging Technologies', color: '#059669', units: 3 },
    { id: 's325', code: 'IT325', name: 'IT Elective 2 – Enterprise Networking, Security, and Automation', color: '#d97706', units: 3 }, // Track 1: Network Design and Administration
  ];
  const components = {};
  subjects.forEach(s => { components[s.id] = [{ name: 'Quizzes', weight: 20 }, { name: 'Activities / Labs', weight: 30 }, { name: 'Major Exam', weight: 50 }]; });
  components.s321 = [{ name: 'Manuscript', weight: 40 }, { name: 'Defense / Presentation', weight: 40 }, { name: 'Consultations', weight: 20 }];
  const milestones = ['Form group & assign roles', 'Title proposal', 'Title defense', 'Chapter 1 – Introduction',
    'Chapter 2 – Review of Related Literature', 'Chapter 3 – Methodology', 'Complete proposal manuscript',
    'Proposal defense', 'Revisions & approval'];
  return {
    v: 1, createdAt: Date.now(), subjects, components,
    tasks: [], classes: [], notes: [], grades: [], sessions: [], attendance: [], links: [],
    fc: { prog: {}, mine: [] }, quiz: { right: 0, total: 0, streak: 0, best: 0 },
    capstone: milestones.map(label => ({ id: uid(), label, done: false, doneAt: null })),
    cap: {
      title: '', adviser: '', members: '', dates: [], consults: [], guide: {},
      chapters: ['Chapter 1 – Introduction', 'Chapter 2 – Review of Related Literature', 'Chapter 3 – Methodology']
        .map(name => ({ id: uid(), name, status: 'todo', revs: [], sentAt: null, updatedAt: null })),
    },
    notified: {}, timer: null, formula: {}, targets: {},
    gc: { clientId: '', token: null, tokenExp: 0, map: {}, courses: {}, lastSync: null, inbox: [], seenAnn: {}, err: null },
    settings: {
      theme: 'auto', scale: 'ph', passing: 75,
      // USTP grades at mid-term and end of term; final grade = 1/3 midterm + 2/3 final by default (Handbook Ch. 14)
      periods: ['Midterm', 'Final'], periodWeights: [33.33, 66.67],
      focusMin: 25, breakMin: 5, remindHours: 24, semWeeks: 18, countExcused: false, semStart: null,
      prescribedUnits: 21, // BSIT 3rd Year 2nd Semester load in the prospectus
      pinHash: null, pinSalt: null, lastBackup: null,
    },
  };
}

function migrate(s) {
  const d = defaultState();
  for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
  s.settings = { ...d.settings, ...s.settings };
  // Old builds defaulted to Prelim/Midterm/Finals; switch to USTP's Midterm/Final if no scores use them yet.
  if (s.settings.periods.join('|') === 'Prelim|Midterm|Finals' && !s.grades.length) {
    s.settings.periods = [...d.settings.periods];
    s.settings.periodWeights = [...d.settings.periodWeights];
  }
  const it325 = s.subjects.find(x => x.id === 's325' && x.name === 'IT Elective 2');
  if (it325) it325.name = d.subjects.find(x => x.id === 's325').name;
  s.subjects.forEach(sub => {
    if (!s.components[sub.id]) s.components[sub.id] = d.components.s322.map(c => ({ ...c }));
    if (sub.units === undefined) sub.units = 3;
  });
  s.gc = { ...d.gc, ...s.gc };
  s.cap = { ...d.cap, ...s.cap };
  s.fc = { ...d.fc, ...s.fc };
  s.quiz = { ...d.quiz, ...s.quiz };
  return s;
}

let S = null;
let saveTimer = null;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 250); }
function flushSave() { clearTimeout(saveTimer); if (S) DB.set('state', S).catch(e => { console.error(e); toast('⚠️ Could not save. Storage may be full.'); }); }

const UI = { view: 'home', taskFilter: 'pending', taskSubject: '', schedMode: 'classes', classId: '', classTab: 'stream', classAllDone: false, backTo: null, progTab: 'grades', notesSubject: '', resSubject: '', capTab: 'overview', msOpen: false, toolTab: 'subnet', snInput: '192.168.10.77/26', quiz: null, fc: null, fcTopic: '', navDir: '', cgTab: 'steps', cgQuery: '', cgOpen: '', cgQ: -1, cgShow: false, sl: { N: '', e: '5' }, lk: { f: ['', '', '', '', ''], set: 'agree', means: '' } };

// ---------- lookups ----------
const subj = id => S.subjects.find(s => s.id === id);
const task = id => S.tasks.find(t => t.id === id);
const colorOf = id => subj(id)?.color || '#888';
const codeOf = id => subj(id)?.code || '—';
const subjectOptions = sel => S.subjects.map(s => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.code)} – ${esc(s.name)}</option>`).join('');
const compOptions = (sid, sel) => (S.components[sid] || []).map(c => `<option ${c.name === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const classesOn = day => S.classes.filter(c => c.day === day).sort((a, b) => minsOf(a.start) - minsOf(b.start));
const byDue = (a, b) => (a.due ? parseLocal(a.due) : Infinity) - (b.due ? parseLocal(b.due) : Infinity);
const capstoneSubject = () => S.subjects.find(s => /IT321/i.test(s.code)) || S.subjects.find(s => /capstone/i.test(s.name));

// ---------- grades ----------
// USTP Student Handbook 2023, Chapter 14 Art. 1 (BOR Res. No. 31, s. 2018)
const USTP_SCALE = [
  [97, '1.00', 'Excellent'], [94, '1.25', ''], [91, '1.50', 'Very Good'], [88, '1.75', ''],
  [85, '2.00', 'Above Average'], [82, '2.25', ''], [79, '2.50', 'Average'], [76, '2.75', ''],
  [75, '3.00', 'Passing'], [72, '3.25', 'Conditional'], [69, '3.50', 'Conditional'],
  [66, '3.75', 'Failed'], [65, '4.00', 'Failed'],
];
// The handbook lists whole-number percentages, so the computed percentage is rounded first.
function ustp(p) { const r = Math.round(p); for (const [min, g, d] of USTP_SCALE) if (r >= min) return { g, d }; return { g: '5.00', d: 'Failed' }; }
const toPH = p => ustp(p).g;
function gradeClass(p) { if (p == null) return 'muted'; const n = +toPH(p); return n <= 3 ? 'ok' : n <= 3.5 ? 'warn' : 'danger'; }
function periodWeightsFor(sid) {
  const { periods, periodWeights } = S.settings;
  const f = S.formula?.[sid];
  if (periods.length === 2 && f === 'third') return [1, 2];
  if (periods.length === 2 && f === 'half') return [1, 1];
  return periodWeights;
}
function formulaLabel(sid) {
  const { periods } = S.settings;
  const w = periodWeightsFor(sid);
  const tot = w.reduce((a, b) => a + (+b || 0), 0) || 1;
  if (periods.length === 2 && Math.abs(w[0] / tot - 1 / 3) < 0.01) return `⅓ ${periods[0]} + ⅔ ${periods[1]}`;
  if (periods.length === 2 && Math.abs(w[0] / tot - 1 / 2) < 0.01) return `½ ${periods[0]} + ½ ${periods[1]}`;
  return periods.map((p, i) => `${p} ${+((w[i] / tot) * 100).toFixed(1)}%`).join(' + ');
}
// Handbook Ch. 18: GPA = sum(grade x units) / total units. Dean's List: GPA 1.75 or better, no failing grade.
function semesterGPA() {
  const rows = S.subjects.map(s => ({ s, p: overallGrade(s.id), u: +s.units || 0 })).filter(r => r.p != null && r.u > 0);
  if (!rows.length) return null;
  const tu = rows.reduce((a, r) => a + r.u, 0);
  const gpa = Math.round((rows.reduce((a, r) => a + +toPH(r.p) * r.u, 0) / tu) * 100) / 100;
  const allPassing = rows.every(r => +toPH(r.p) <= 3);
  const level = !allPassing ? null : gpa <= 1.25 ? 'First Honor' : gpa <= 1.5 ? 'Second Honor' : gpa <= 1.75 ? 'Third Honor' : null;
  // Handbook Ch. 18: units enrolled must be at least 85% of the prescribed load, and not below 6 units.
  const enrolled = S.subjects.reduce((a, s) => a + (+s.units || 0), 0);
  const prescribed = +S.settings.prescribedUnits || 0;
  const needUnits = Math.max(6, Math.ceil(prescribed * 0.85 - 1e-9));
  const loadOk = enrolled >= needUnits;
  return { gpa, tu, counted: rows.length, allPassing, level, honor: loadOk ? level : null, enrolled, prescribed, needUnits, loadOk };
}
function fmtGrade(p, short) {
  if (p == null) return '—';
  const sc = S.settings.scale;
  if (sc === 'ph') return toPH(p);
  if (sc === 'both') return short ? toPH(p) : `${p.toFixed(1)}% · ${toPH(p)}`;
  return `${p.toFixed(1)}%`;
}
function periodGrade(sid, period) {
  let wsum = 0, acc = 0;
  for (const c of S.components[sid] || []) {
    const items = S.grades.filter(g => g.subjectId === sid && g.period === period && g.component === c.name);
    const tot = items.reduce((a, g) => a + (+g.total || 0), 0);
    if (!items.length || !tot) continue;
    const sc = items.reduce((a, g) => a + (+g.score || 0), 0);
    acc += (sc / tot) * 100 * (+c.weight || 0);
    wsum += +c.weight || 0;
  }
  return wsum ? acc / wsum : null;
}
function overallGrade(sid) {
  const { periods } = S.settings;
  const weights = periodWeightsFor(sid);
  let wsum = 0, acc = 0;
  periods.forEach((p, i) => {
    const g = periodGrade(sid, p);
    if (g != null) { const w = +weights[i] || 0; acc += g * w; wsum += w; }
  });
  return wsum ? acc / wsum : null;
}

// ---------- "What do I need?" calculator ----------
// Splits the final grade into the part already earned (components with scores) and the part
// still to come (components with no scores yet, in any period), then solves for the average
// needed on the remaining part. Scored components are assumed to stay at their current average.
const TARGETS = USTP_SCALE.filter(([, g]) => +g <= 3).map(([, g, d]) => ({ g, d }));
const minPctFor = g => USTP_SCALE.find(r => r[1] === g)[0] - 0.5; // 87.5 rounds to 88, the 1.75 cutoff
const ceil1 = x => Math.ceil(x * 10 - 1e-9) / 10;
function remainingWork(sid) {
  const comps = (S.components[sid] || []).filter(c => +c.weight > 0);
  const periods = S.settings.periods, pw = periodWeightsFor(sid);
  const W = periods.reduce((a, _, i) => a + (+pw[i] || 0), 0);
  const CW = comps.reduce((a, c) => a + +c.weight, 0);
  if (!comps.length || !W || !CW) return null;
  let known = 0, rem = 0;
  const left = [];
  periods.forEach((p, i) => {
    const pf = (+pw[i] || 0) / W;
    if (!pf) return;
    comps.forEach(c => {
      const items = S.grades.filter(g => g.subjectId === sid && g.period === p && g.component === c.name);
      const tot = items.reduce((a, g) => a + (+g.total || 0), 0);
      const share = pf * (+c.weight / CW);
      if (items.length && tot) known += share * (items.reduce((a, g) => a + (+g.score || 0), 0) / tot) * 100;
      else { rem += share; left.push({ period: p, name: c.name, share: share * 100 }); }
    });
  });
  return { known, rem, left };
}
function neededFor(rw, g) { return rw && rw.rem > 1e-9 ? (minPctFor(g) - rw.known) / rw.rem : null; }
function neededText(x) { return x == null ? '—' : x <= 0 ? 'Secured ✓' : x > 100 ? 'Out of reach' : `${ceil1(x)}%`; }
function neededClass(x) { return x == null ? 'muted' : x <= 0 ? 'ok' : x > 100 ? 'danger' : x > 90 ? 'warn' : ''; }

// ---------- progress stats ----------
function activeDays() {
  const set = new Set();
  S.tasks.forEach(t => { if (t.done && t.doneAt) set.add(dayKey(new Date(t.doneAt))); });
  S.sessions.forEach(s => set.add(dayKey(new Date(s.at))));
  return set;
}
function streaks() {
  const set = activeDays();
  let cur = 0;
  const d = new Date();
  if (!set.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (set.has(dayKey(d))) { cur++; d.setDate(d.getDate() - 1); }
  let best = 0, run = 0, prev = null;
  for (const k of [...set].sort()) {
    const dt = parseDay(k);
    run = prev && dayDiff(dt, prev) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = dt;
  }
  return { cur, best: Math.max(best, cur), today: set.has(dayKey(new Date())) };
}
function weekStats(offset = 0) {
  const start = startOfWeek(); start.setDate(start.getDate() + offset * 7);
  const end = new Date(start); end.setDate(end.getDate() + 7);
  const inW = ts => ts >= start.getTime() && ts < end.getTime();
  const done = S.tasks.filter(t => t.done && t.doneAt && inW(t.doneAt));
  const withDue = done.filter(t => t.due);
  const onTime = withDue.filter(t => t.doneAt <= parseLocal(t.due).getTime()).length;
  const ses = S.sessions.filter(s => inW(s.at));
  const per = {};
  S.subjects.forEach(s => { per[s.id] = { done: 0, minutes: 0 }; });
  done.forEach(t => { if (per[t.subjectId]) per[t.subjectId].done++; });
  ses.forEach(s => { if (per[s.subjectId]) per[s.subjectId].minutes += s.minutes; });
  return {
    start, end, done: done.length,
    onTimePct: withDue.length ? Math.round((onTime / withDue.length) * 100) : null,
    minutes: ses.reduce((a, s) => a + s.minutes, 0), sessions: ses.length, per,
  };
}

// ---------- UI primitives ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

let sheetClearTimer;
function openSheet(title, inner, { onSubmit, onMount } = {}) {
  clearTimeout(sheetClearTimer);
  const root = $('#sheet');
  root.innerHTML = `<div class="backdrop" data-act="close-sheet"></div>
    <form class="panel" autocomplete="off">
      <div class="handle"></div>
      <div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-act="close-sheet" aria-label="Close">✕</button></div>
      <div class="sheet-body">${inner}</div>
    </form>`;
  const form = $('form', root);
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!onSubmit) return;
    const r = onSubmit(Object.fromEntries(new FormData(form)), form);
    if (r !== false) closeSheet();
  });
  if (onMount) onMount(form);
  // Opened with the + button: the sheet grows out of the button like a bubble.
  const fromFab = sheetOrigin && Date.now() - sheetOrigin.t < 500 && motionOK() && !root.classList.contains('open');
  sheetOrigin = null;
  root.classList.toggle('from-fab', !!fromFab);
  if (fromFab) {
    const f = $('#fab').getBoundingClientRect(), pr = form.getBoundingClientRect();
    form.style.setProperty('--fx', (f.left + f.width / 2 - pr.left) + 'px');
    form.style.setProperty('--fy', (f.top + f.height / 2 - (pr.top - 40)) + 'px');
  }
  // The page behind tucks back around the middle of the screen.
  const v = $('#view');
  v.style.setProperty('--tuck', (window.scrollY + window.innerHeight * 0.45 - v.offsetTop) + 'px');
  sheetDrag(form, root);
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => requestAnimationFrame(() => { if (document.body.classList.contains('sheet-open')) root.classList.add('open'); }));
}
let sheetOrigin = null;
// iPhone ignores "no zoom" in the page settings, so block pinch gestures directly.
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
// Swipe the sheet down to close it; let go early and it springs back.
function sheetDrag(panel, root) {
  let y0 = null, dy = 0, t0 = 0, dragging = false;
  const backdrop = $('.backdrop', root);
  panel.addEventListener('touchstart', e => {
    const onTop = e.target.closest('.handle, .sheet-head');
    if (!onTop && (panel.scrollTop > 0 || e.target.closest('textarea, select, input[type=range]'))) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); dragging = false;
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (!dragging && dy > 6 && panel.scrollTop <= 0) { dragging = true; root.classList.add('dragging'); }
    if (!dragging) return;
    e.preventDefault();
    const pull = Math.max(0, dy);
    panel.style.transform = `translateY(${pull}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - pull / 500));
  }, { passive: false });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    if (!dragging) return;
    dragging = false;
    root.classList.remove('dragging');
    const fast = dy / Math.max(1, Date.now() - t0) > 0.6;
    backdrop.style.opacity = '';
    if (dy > 130 || (fast && dy > 40)) { root.classList.remove('from-fab'); panel.style.transform = ''; closeSheet(); }
    else panel.style.transform = '';
  };
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
}
function closeSheet() {
  const root = $('#sheet');
  root.classList.remove('open');
  document.body.classList.remove('sheet-open');
  clearTimeout(sheetClearTimer);
  sheetClearTimer = setTimeout(() => { if (!root.classList.contains('open')) { root.innerHTML = ''; root.classList.remove('from-fab'); } }, 560);
  if (updateReady) setTimeout(applyUpdate, 600);
}
const sheetOpen = () => $('#sheet').classList.contains('open');

function showPhoto(src) {
  const v = $('#photo');
  v.innerHTML = `<img alt="Photo" src="${esc(src)}">`;
  v.hidden = false;
  v.onclick = () => { v.hidden = true; v.innerHTML = ''; };
}

const emptyState = (ico, title, text) => `<div class="empty"><div class="e-ico">${ico}</div><b>${esc(title)}</b><div class="small">${esc(text)}</div></div>`;

async function shareOrDownload(filename, text, mime, preferShare) {
  const blob = new Blob([text], { type: mime });
  if (preferShare && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return true; }
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return true;
}

// ---------- rendering ----------
const TITLES = { capguide: 'Capstone guide', class: 'Class', classinfo: 'Class info', tools: 'Networking tools', resources: 'Study resources', home: 'Today', tasks: 'Tasks', schedule: 'Classes', progress: 'Progress', more: 'More', notes: 'Notes', focus: 'Focus timer', settings: 'Settings', backup: 'Backup & restore', about: 'Privacy' };
const SUBPAGES = ['class', 'capguide', 'notes', 'classinfo', 'tools', 'focus', 'resources', 'settings', 'backup', 'about'];

// ---------- motion ----------
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const motionOK = () => !reduceMotion.matches;
function animateView() {
  const v = $('#view');
  [...v.children].forEach((el, i) => el.style.setProperty('--i', Math.min(i, 12)));
  v.classList.remove('enter', 'push', 'pop'); void v.offsetWidth;
  v.classList.add('enter');
  if (UI.navDir) { v.classList.add(UI.navDir); const L = $('.large'); L.classList.remove('push', 'pop'); void L.offsetWidth; L.classList.add(UI.navDir); }
  UI.navDir = '';
  const t = $('#title');
  t.classList.remove('title-in'); void t.offsetWidth; t.classList.add('title-in');
  countUp(v);
}
function countUp(root) {
  root.querySelectorAll('.count').forEach(el => {
    const m = el.textContent.trim().match(/^(\d+(?:\.\d+)?)(.*)$/);
    if (!m) return;
    const target = parseFloat(m[1]), dec = (m[1].split('.')[1] || '').length, suffix = m[2];
    if (!target) return;
    const t0 = performance.now(), dur = 800;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * e).toFixed(dec) + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function burst(el, color) {
  if (!motionOK() || !el) return;
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 12; i++) {
    const p = document.createElement('i');
    const a = (i / 12) * Math.PI * 2 + Math.random() * 0.3, d = 24 + Math.random() * 18;
    p.className = 'spark';
    p.style.cssText = `left:${cx}px;top:${cy}px;--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;background:${color}`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 700);
  }
}
function confetti() {
  if (!motionOK()) return;
  const colors = ['#4f46e5', '#7c3aed', '#e11d48', '#059669', '#d97706', '#2563eb', '#db2777'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    p.style.cssText = `left:${Math.random() * 100}vw;background:${colors[i % colors.length]};--x:${(Math.random() - 0.5) * 180}px;--r:${Math.random() * 900 - 450}deg;animation-duration:${1.8 + Math.random() * 1.5}s;animation-delay:${Math.random() * 0.35}s;width:${6 + Math.random() * 6}px;height:${8 + Math.random() * 9}px`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 4000);
  }
}
// iOS Safari only shows :active press styles when a touch listener exists
document.addEventListener('touchstart', () => {}, { passive: true });

function backTarget() {
  const v = UI.view;
  return v === 'class' ? 'schedule' : UI.backTo && UI.backTo !== v ? UI.backTo : 'more';
}
function render(opts = {}) {
  const v = UI.view;
  $('#view').classList.remove('enter', 'push', 'pop');
  const title = v === 'class' ? (subj(UI.classId)?.code || 'Class') : TITLES[v];
  $('#title').textContent = title;
  $('#mini').textContent = title;
  document.body.dataset.view = v;
  if (SUBPAGES.includes(v)) { const to = backTarget(); $('#back-label').textContent = to === 'class' ? (subj(UI.classId)?.code || 'Class') : TITLES[to]; }
  $('#subtitle').textContent = v === 'home'
    ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : '';
  $('#subtitle').hidden = v !== 'home';
  $('#back').hidden = !SUBPAGES.includes(v);
  $('#view').innerHTML = VIEWS[v]();
  if (opts.anim && motionOK()) animateView();
  UI.navDir = '';
  const tab = v === 'class' ? 'schedule' : SUBPAGES.includes(v) ? 'more' : (v === 'more' ? 'more' : v);
  const backTab = UI.backTo === 'class' || v === 'class' ? 'schedule' : UI.backTo && !SUBPAGES.includes(UI.backTo) ? UI.backTo : null;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === (SUBPAGES.includes(v) && backTab ? backTab : tab)));
  $('#fab').hidden = !['home', 'tasks', 'schedule', 'notes'].includes(v) && !(v === 'progress' && UI.progTab === 'grades') && !(v === 'class' && UI.classTab !== 'info');
  if (v === 'backup') fillStorageEstimate();
  placeSegPills();
  placeTabBlob();
  updateScrolled();
  updateBadge();
}
// iPhone-style segmented controls: a white pill slides from the old choice to the new one.
const segPrev = {};
function placeSegPills() {
  $$('#view .seg').forEach((seg, i) => {
    const on = seg.querySelector('button.on');
    if (!on) return;
    const key = UI.view + ':' + i, pill = document.createElement('i');
    pill.className = 'seg-pill'; seg.prepend(pill); seg.classList.add('has-pill');
    const to = { x: on.offsetLeft, w: on.offsetWidth }, from = segPrev[key];
    const set = r => { pill.style.width = r.w + 'px'; pill.style.transform = `translateX(${r.x}px)`; };
    if (from && motionOK() && (from.x !== to.x || from.w !== to.w)) { set(from); void pill.offsetWidth; pill.classList.add('slide'); void pill.offsetWidth; set(to); }
    else set(to);
    segPrev[key] = to;
  });
}
let tabPrev = null;
function placeTabBlob() {
  const nav = $('#tabs'), on = nav.querySelector('button.on');
  let blob = nav.querySelector('.tab-blob');
  if (!blob) { blob = document.createElement('i'); blob.className = 'tab-blob'; nav.prepend(blob); }
  if (!on) { blob.style.opacity = 0; return; }
  const to = { x: on.offsetLeft, w: on.offsetWidth };
  blob.style.opacity = 1;
  const animate = tabPrev && motionOK() && tabPrev.x !== to.x;
  blob.classList.toggle('slide', !!animate);
  if (animate) { blob.classList.remove('squish'); void blob.offsetWidth; blob.classList.add('squish'); }
  blob.style.width = to.w + 'px'; blob.style.transform = `translateX(${to.x}px)`;
  tabPrev = to;
}
// The large title scrolls away; a small title fades into the glass bar.
function updateScrolled() { document.body.classList.toggle('scrolled', window.scrollY > 34); }
window.addEventListener('scroll', updateScrolled, { passive: true });
window.addEventListener('resize', () => { placeSegPills(); tabPrev = null; placeTabBlob(); });
function go(v, track = true) {
  if (!UI.navDir) UI.navDir = track && SUBPAGES.includes(v) && v !== UI.view ? 'push' : '';
  if (track && SUBPAGES.includes(v) && v !== UI.view) UI.backTo = UI.view; // remember where a sub-page was opened from
  if (!SUBPAGES.includes(v)) UI.backTo = null;
  UI.view = v; render({ anim: true }); window.scrollTo(0, 0);
}

// ----- Home -----
// Everything on Today that needs action, as rows of one card (empty → no card at all).
function attentionRows(now, pending) {
  const rows = [];
  const overdue = pending.filter(t => t.due && parseLocal(t.due) < now);
  const soon = pending.filter(t => { if (!t.due) return false; const d = parseLocal(t.due); return d >= now && d - now < DAY_MS; }).sort(byDue);
  if (overdue.length) rows.push(['danger', '⚠️', `${plural(overdue.length, 'overdue task')}`, 'Tap to catch up', 'data-act="go" data-go="tasks"']);
  if (soon.length) rows.push(['warn', '⏰', `${plural(soon.length, 'task')} due within 24 hours`, soon.map(t => t.title).join(', '), 'data-act="go" data-go="tasks"']);
  const nd = capNextDate();
  if (nd) {
    const d = parseLocal(nd.date), days = dayDiff(d, now);
    if (days <= 30) rows.push([days <= 3 ? 'warn' : 'info', '🎓', `${nd.label} ${days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days'}`, `${fmtLong(d)} · ${fmtClock(d)}${nd.place ? ' · ' + nd.place : ''}`, 'data-act="cap-open"']);
  }
  if (S.gc.inbox.length) rows.push(['info', '📢', plural(S.gc.inbox.length, 'Classroom announcement'), S.gc.inbox.map(a => codeOf(a.sid)).filter((v, i, x) => x.indexOf(v) === i).join(', ') + ' · tap to review', 'data-act="gc-inbox"']);
  const attWarn = S.subjects.map(s => ({ s, st: attendanceStats(s.id) })).filter(x => ['over', 'edge', 'warn'].includes(x.st.status));
  if (attWarn.length) rows.push([attWarn.some(x => x.st.status !== 'warn') ? 'danger' : 'warn', '📋', 'Attendance warning', attWarn.map(x => `${x.s.code}: ${attendanceShort(x.st)}`).join(' · '), 'data-act="att-open"']);
  const hasData = S.tasks.length + S.grades.length + S.notes.length > 0, lb = S.settings.lastBackup;
  if (hasData && (lb ? Date.now() - lb > 14 * DAY_MS : Date.now() - S.createdAt > 7 * DAY_MS)) rows.push(['info', '💾', 'Back up your data', lb ? 'Last backup ' + fmtDate(new Date(lb)) : 'You have never made a backup', 'data-act="go" data-go="backup"']);
  return rows;
}

function viewHome() {
  const now = new Date();
  const hr = now.getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const pending = S.tasks.filter(t => !t.done);
  const st = streaks();
  let html = homeSky(now, greet, pending, st) + homeInk(now, pending);

  const rows = attentionRows(now, pending);
  if (rows.length) html += `<div class="card attn"><h3>Needs attention</h3>${rows.map(([lvl, ico, title, sub, act]) => `<button class="attn-row ${lvl}" ${act}>
      <span class="attn-ico">${ico}</span><span class="grow"><b>${esc(title)}</b><small class="ellip">${esc(sub)}</small></span><span class="chev">›</span></button>`).join('')}</div>`;

  // today's classes
  const today = classesOn(now.getDay());
  html += `<div class="card"><h3>Today's classes <button class="link" data-act="sched-open" data-v="today">See all</button></h3>`;
  html += today.length ? classList(today, true) : `<p class="small muted">${S.classes.length ? 'No classes today 🎉' : 'Add your class times in Classes → Week.'}</p>`;
  html += `</div>`;

  // upcoming tasks
  const upcoming = pending.filter(t => t.due).sort(byDue).slice(0, 5);
  html += `<div class="card"><h3>Up next <button class="link" data-act="go" data-go="tasks">See all</button></h3>`;
  html += upcoming.length ? upcoming.map(taskItem).join('') : `<p class="small muted">Nothing due. Tap + to add a task.</p>`;
  html += `</div>`;

  // classes: one row of chips (the Classes tab has the full cards)
  if (S.subjects.length) html += `<div class="sec">Your classes</div><div class="chips cchips">${S.subjects.map(s => {
    const n = S.tasks.filter(t => t.subjectId === s.id && !t.done).length;
    return `<button class="chip cl" style="--c:${s.color}" data-act="class-open" data-id="${s.id}"><i></i>${esc(s.code)}${n ? `<span class="cl-n">${n}</span>` : ''}</button>`;
  }).join('')}</div>`;
  return html;
}

// ----- Home header: a sky that changes with the time of day -----
function nextClassInfo(now) {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const short = m => m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : `${m}m`;
  for (let k = 0; k < 7; k++) {
    const day = (now.getDay() + k) % 7, list = classesOn(day);
    const c = k === 0 ? list.find(x => minsOf(x.end) > nowMin) : list[0];
    if (!c) continue;
    const s = subj(c.subjectId), code = s?.code || 'Class';
    if (k === 0 && minsOf(c.start) <= nowMin) return { c, s, code, k, chip: `${code} · NOW`, line: `${code} is on now` };
    if (k === 0) { const m = short(minsOf(c.start) - nowMin); return { c, s, code, k, chip: `${code} IN ${m.toUpperCase()}`, line: `${code} starts in ${m}` }; }
    const dn = k === 1 ? 'tomorrow' : DAYS_LONG[day];
    return { c, s, code, k, chip: `${code} · ${dn.toUpperCase()}`, line: `next class is ${code} ${dn === 'tomorrow' ? 'tomorrow' : 'on ' + dn}` };
  }
  return null;
}
const skyPhase = h => h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'evening' : 'night';
const hrMin = m => `${Math.floor(m / 60)}<small>HR</small> ${String(m % 60).padStart(2, '0')}<small>MIN</small>`;
function homeSky(now, greet, pending, st) {
  const nc = nextClassInfo(now);
  const weekEnd = new Date(now); weekEnd.setDate(weekEnd.getDate() + 7);
  const dueWeek = S.tasks.filter(t => t.due && parseLocal(t.due) <= weekEnd && (!t.done || (t.doneAt && now - t.doneAt < 7 * DAY_MS)));
  const doneWeek = dueWeek.filter(t => t.done).length;
  const pct = dueWeek.length ? Math.round(doneWeek / dueWeek.length * 100) : 0;
  const left = dueWeek.length - doneWeek;
  const head = `${greet}. ` + (left ? `${plural(left, 'task')} left this week` : dueWeek.length ? 'Everything due this week is done' : 'Nothing due this week')
    + (nc ? `, and ${nc.line}.` : '.');
  const g = semesterGPA(), w = weekStats(0);
  const gPos = g ? Math.max(0, Math.min(100, (g.gpa - 1) / 4 * 100)) : null;
  const todayN = classesOn(now.getDay()).length;
  const strip = [nc ? `📍 ${esc((nc.c.room || nc.code).toUpperCase())} · ${fmtHM(nc.c.start)}` : '📍 NO CLASSES SET', `🔥 ${st.cur} ${st.cur === 1 ? 'DAY' : 'DAYS'}`, `📚 ${todayN} TODAY`];
  return `<section class="sky sky-${skyPhase(now.getHours())}">
    <div class="sky-top">${nc ? `<button class="pill-chip" data-act="class-open" data-id="${nc.c.subjectId}"><i style="background:${nc.s?.color || '#fff'}"></i>NEXT: ${esc(nc.chip)} ↗</button>` : `<button class="pill-chip" data-act="sched-open" data-v="week">ADD YOUR CLASSES ↗</button>`}
      <span class="sky-date">${DAYS[now.getDay()].toUpperCase()} · ${now.getDate()}</span></div>
    <h2 class="headline">${esc(head)}</h2>
    <button class="meter" data-act="go" data-go="tasks" aria-label="This week: ${doneWeek} of ${dueWeek.length} tasks done"><i style="--w:${pct}%"></i><span>THIS WEEK: ${doneWeek}/${dueWeek.length} TASKS (${pct}%)</span></button>
    <div class="tiles">
      <button class="tile" data-act="prog-open" data-v="grades"><span class="tile-k">GPA<b>${g ? esc(g.honor ? '★' : '') : ''}</b></span><span class="gscale"><i style="left:${gPos ?? 0}%;${gPos == null ? 'display:none' : ''}"></i></span>
        <b class="tile-n">${g ? `<span class="count">${g.gpa.toFixed(2)}</span>` : '—'}</b><span class="tile-s">${g ? (g.honor ? esc(g.honor) : g.allPassing ? 'Projected' : 'Needs attention') : 'No grades yet'}</span>
        <span class="tile-btn">📊 Grades</span></button>
      <button class="tile" data-act="go" data-go="focus"><span class="tile-k">FOCUS · WEEK</span>
        <b class="tile-n">${hrMin(w.minutes)}</b><span class="tile-s">${plural(w.sessions, 'session')}</span>
        <span class="tile-btn">▶ Start</span></button>
    </div>
    <div class="strip">${strip.map(x => `<span>${x}</span>`).join('')}</div>
    ${semArc(now)}
  </section>`;
}
function semArc(now) {
  const st = S.settings;
  if (!st.semStart) return `<button class="arc-set" data-act="go" data-go="settings"><b>Semester tracker</b><span>Set the date your semester started (More → Settings) to see which week you're in. ›</span></button>`;
  const start = parseDay(st.semStart), weeks = +st.semWeeks || 18;
  const end = new Date(start); end.setDate(end.getDate() + weeks * 7 - 1);
  const f = Math.max(0, Math.min(1, (now - start) / (weeks * 7 * DAY_MS)));
  const wk = now < start ? 0 : Math.min(weeks, Math.floor((now - start) / (7 * DAY_MS)) + 1);
  const cx = 160, cy = 163.85, R = 150, a0 = -158.96 * Math.PI / 180, a1 = -21.04 * Math.PI / 180, a = a0 + f * (a1 - a0);
  const sx = (cx + R * Math.cos(a)).toFixed(1), sy = (cy + R * Math.sin(a)).toFixed(1);
  const center = now < start ? `<b>Starts</b><span>${fmtDate(start)}</span>` : now > end ? `<b>Done!</b><span>Semester over</span>` : `<b>Week ${wk}</b><span>of ${weeks} · ${Math.round(f * 100)}% done</span>`;
  return `<div class="arc">
    <svg viewBox="0 0 320 120" aria-hidden="true">
      <defs><linearGradient id="arcg" x1="0" x2="1"><stop offset="0" stop-color="#ffcc33"/><stop offset="1" stop-color="#ff8a1f"/></linearGradient></defs>
      <path d="M20 110 A150 150 0 0 1 300 110" class="arc-track" pathLength="100"/>
      <path d="M20 110 A150 150 0 0 1 300 110" class="arc-fill" pathLength="100" style="stroke-dasharray:${(f * 100).toFixed(1)} 100"/>
      <text class="arc-lbl" x="34" y="72" transform="rotate(-38 34 72)">START</text><text class="arc-lbl" x="262" y="56" transform="rotate(38 262 56)">FINALS</text>
      <g class="sun" style="transform:translate(${sx}px,${sy}px)"><circle r="13" class="sun-glow"/><circle r="8" class="sun-core"/></g>
    </svg>
    <div class="arc-mid">${center}</div>
    <div class="arc-ends"><span><small>Started</small>${fmtDate(start)}</span><span><small>Ends</small>${fmtDate(end)}</span></div>
  </div>`;
}
// ----- Home: dark "This week" panel -----
const INK_ICO = {
  done: '<path d="M8 12.5l2.6 2.6L16 9.5"/><circle cx="12" cy="12" r="9"/>',
  focus: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>',
  cls: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20M9 7.5h6"/>',
  over: '<path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
};
function homeInk(now, pending) {
  const w = weekStats(0);
  const over = pending.filter(t => t.due && parseLocal(t.due) < now).length;
  const meets = S.classes.length;
  const rows = [
    ['done', 'Tasks done', 'since Monday', `<span class="count">${w.done}</span>`, 'data-act="task-done-open"'],
    ['focus', 'Focus time', plural(w.sessions, 'session'), fmtMin(w.minutes), 'data-act="prog-open" data-v="report"'],
    ['cls', 'Classes', 'each week', `<span class="count">${meets}</span>`, 'data-act="sched-open" data-v="week"'],
    ['over', 'Overdue', over ? 'catch up soon' : 'all clear', `<span class="count">${over}</span>`, 'data-act="go" data-go="tasks"'],
  ];
  return `<div class="ink"><div class="ink-tab">This week</div><div class="ink-body">${rows.map(([i, t, sub, n, act]) => `<button class="ink-row" ${act}>
    <svg viewBox="0 0 24 24" aria-hidden="true">${INK_ICO[i]}</svg><span class="grow"><b>${t}</b><small>${sub}</small></span><em>${n}</em></button>`).join('')}</div></div>`;
}

function taskItem(t) {
  const d = t.due ? parseLocal(t.due) : null;
  const over = !t.done && d && d < new Date();
  return `<div class="item task ${t.done ? 'done' : ''}" data-act="edit-task" data-id="${t.id}" style="--c:${colorOf(t.subjectId)}">
    <button class="check ${t.done ? 'on' : ''}" data-act="toggle-task" data-id="${t.id}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}"></button>
    <div class="grow">
      <div class="title">${esc(t.title)}</div>
      <div class="meta"><span class="tag">${esc(codeOf(t.subjectId))}</span><span>${esc(t.type)}</span>${t.gc?.id ? '<span class="gc-badge">Classroom</span>' : ''}${t.priority === 'high' ? '<span class="pri">! High</span>' : ''}<span class="${over ? 'danger' : ''}">${t.done ? '✓ Done ' + fmtDate(new Date(t.doneAt)) : d ? fmtDue(d) : 'No due date'}</span></div>
    </div>
  </div>`;
}

// ----- Tasks -----
function viewTasks() {
  const f = UI.taskFilter, sf = UI.taskSubject;
  const seg = `<div class="seg">${[['pending', 'To do'], ['done', 'Done'], ['all', 'All']].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-act="task-filter" data-v="${k}">${l}</button>`).join('')}</div>`;
  const chips = `<div class="hchips"><button class="chip ${!sf ? 'on' : ''}" data-act="task-subj" data-v="">All</button>${S.subjects.map(s => `<button class="chip ${sf === s.id ? 'on' : ''}" style="--c:${s.color}" data-act="task-subj" data-v="${s.id}">${esc(s.code)}</button>`).join('')}</div>`;
  let list = S.tasks.filter(t => (f === 'all' || (f === 'done' ? t.done : !t.done)) && (!sf || t.subjectId === sf));
  const bar = gcBar();
  if (!list.length) {
    return seg + bar + chips + (f === 'done' ? emptyState('✅', 'No completed tasks yet', 'Tasks you finish will show up here.') : emptyState('📝', 'No tasks here', 'Tap + to add an assignment, quiz, exam or project.'));
  }
  const now = new Date();
  const groups = [['Overdue', []], ['Today', []], ['Tomorrow', []], ['This week', []], ['Later', []], ['No due date', []], ['Completed', []]];
  const G = Object.fromEntries(groups);
  list.forEach(t => {
    if (t.done) return G.Completed.push(t);
    if (!t.due) return G['No due date'].push(t);
    const d = parseLocal(t.due);
    if (d < now) return G.Overdue.push(t);
    const dd = dayDiff(d, now);
    if (dd === 0) G.Today.push(t);
    else if (dd === 1) G.Tomorrow.push(t);
    else if (dd < 7) G['This week'].push(t);
    else G.Later.push(t);
  });
  G.Completed.sort((a, b) => b.doneAt - a.doneAt);
  return seg + bar + chips + groups.filter(([, a]) => a.length).map(([name, a]) =>
    `<div class="sec ${name === 'Overdue' ? 'danger' : ''}">${name} · ${a.length}</div><div class="card">${(name === 'Completed' ? a : a.sort(byDue)).map(taskItem).join('')}</div>`
  ).join('');
}

function defaultDue() { const n = new Date(); return toLocalInput(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 23, 59)); }

function taskForm(t, draft) {
  const isNew = !t;
  const v = t || { title: '', subjectId: UI.taskSubject || S.subjects[0]?.id, type: 'Assignment', due: defaultDue(), priority: 'med', notes: '', ...draft };
  const gcLink = (t || draft)?.gc?.link;
  openSheet(isNew ? 'New task' : 'Edit task', `
    <label class="field"><span>Title</span><input name="title" required maxlength="140" value="${esc(v.title)}" placeholder="e.g. Chapter 1 draft"></label>
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(v.subjectId)}</select></label>
    <div class="two">
      <label class="field"><span>Type</span><select name="type">${opts(TASK_TYPES, v.type)}</select></label>
      <label class="field"><span>Priority</span><select name="priority">${PRIORITIES.map(([k, l]) => `<option value="${k}" ${k === v.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Due date & time</span><input type="datetime-local" name="due" value="${esc(v.due || '')}"></label>
    <label class="field"><span>Notes (optional)</span><textarea name="notes" rows="3" placeholder="Instructions, links, group mates…">${esc(v.notes)}</textarea></label>
    <div class="actions">
      <button class="btn primary" type="submit">${isNew ? 'Add task' : 'Save changes'}</button>
      ${gcLink ? `<a class="btn" href="${esc(gcLink)}" target="_blank" rel="noopener noreferrer">🏫 Open in Google Classroom</a>` : ''}
      ${isNew ? '' : `${t.due ? `<button type="button" class="btn" data-act="ics-task" data-id="${t.id}">📅 Add to iPhone Calendar (with alarms)</button>` : ''}
      <button type="button" class="btn danger-text" data-act="del-task" data-id="${t.id}">Delete task</button>`}
    </div>`, {
    onSubmit: d => {
      const clean = { title: d.title.trim(), subjectId: d.subjectId, type: d.type, priority: d.priority, due: d.due || '', notes: d.notes.trim() };
      if (!clean.title) { toast('Please enter a title'); return false; }
      if (isNew) {
        S.tasks.push({ id: uid(), ...clean, done: false, doneAt: null, createdAt: Date.now(), ...(draft?.gc ? { gc: draft.gc } : {}) });
        if (draft?.gc?.ann) S.gc.inbox = S.gc.inbox.filter(a => a.id !== draft.gc.ann);
        toast('Task added');
      }
      else Object.assign(t, clean);
      save(); render(); checkReminders();
    },
  });
}

function icsFor(t) {
  const d = parseLocal(t.due);
  const f = x => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
  const end = new Date(d.getTime() + (t.mins || 30) * 60000);
  const ie = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SemTrack//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${t.id}@semtrack.local`, `DTSTAMP:${stamp}`, `DTSTART:${f(d)}`, `DTEND:${f(end)}`,
    `SUMMARY:${ie(codeOf(t.subjectId) + ' · ' + t.title)}`, `DESCRIPTION:${ie(t.type + (t.notes ? '\n' + t.notes : ''))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t.alarm1 || 'Due tomorrow'}`, 'TRIGGER:-P1D', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t.alarm2 || 'Due in 1 hour'}`, 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

// ----- Schedule -----
function classList(list, withStatus) {
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  let nextMarked = false;
  return list.map(c => {
    let status = '';
    if (withStatus) {
      const a = minsOf(c.start), b = minsOf(c.end);
      if (nowMin >= a && nowMin < b) status = 'now';
      else if (nowMin >= b) status = 'past';
      else if (!nextMarked) { status = 'next'; nextMarked = true; }
    }
    const s = subj(c.subjectId);
    const where = [c.room && '📍 ' + esc(c.room), c.teacher && '👤 ' + esc(c.teacher)].filter(Boolean).join(' · ');
    return `<div class="cls ${status === 'past' ? 'past' : ''}" data-act="edit-class" data-id="${c.id}" style="--c:${s?.color || '#888'}">
      <div class="time">${fmtHM(c.start)}<small>${fmtHM(c.end)}</small></div>
      <div class="stripe"></div>
      <div class="grow">
        <div class="row"><b class="grow ellip">${esc(s?.code || '—')}</b>${status === 'now' ? '<span class="badge now">NOW</span>' : status === 'next' ? '<span class="badge">NEXT</span>' : ''}</div>
        <div class="small muted ellip">${esc(s?.name || '')}</div>
        ${where ? `<div class="small muted ellip">${where}</div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function viewSchedule() {
  const m = UI.schedMode;
  const seg = `<div class="seg">${[['classes', 'Classes'], ['today', 'Today'], ['week', 'Week'], ['attend', 'Attendance']].map(([k, l]) => `<button class="${m === k ? 'on' : ''}" data-act="sched-mode" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (m === 'classes') return seg + classesGrid();
  if (m === 'attend') return seg + viewAttendance();
  if (!S.classes.length) return seg + emptyState('🗓️', 'No classes yet', 'Tap + to add your classes. You can pick several days at once.');
  const now = new Date();
  if (m === 'today') {
    const t = classesOn(now.getDay());
    const tmr = classesOn((now.getDay() + 1) % 7);
    return seg + `<div class="sec day-today">${DAYS_LONG[now.getDay()]}</div><div class="card">${t.length ? classList(t, true) : '<p class="small muted">No classes today 🎉</p>'}</div>
      <div class="sec">Tomorrow · ${DAYS_LONG[(now.getDay() + 1) % 7]}</div><div class="card">${tmr.length ? classList(tmr, false) : '<p class="small muted">No classes tomorrow</p>'}</div>`;
  }
  return seg + WEEK_ORDER.map(d => {
    const cs = classesOn(d);
    if (!cs.length) return '';
    return `<div class="sec ${d === now.getDay() ? 'day-today' : ''}">${DAYS_LONG[d]}${d === now.getDay() ? ' · Today' : ''}</div><div class="card">${classList(cs, d === now.getDay())}</div>`;
  }).join('');
}

function classForm(c) {
  const isNew = !c;
  const v = c || { subjectId: S.subjects[0]?.id, day: new Date().getDay(), start: '08:00', end: '09:30', room: '', teacher: '' };
  const dayField = isNew
    ? `<div class="field"><span>Days</span><div class="picks">${WEEK_ORDER.map(n => `<label><input type="checkbox" name="d_${n}"><span>${DAYS[n]}</span></label>`).join('')}</div></div>`
    : `<label class="field"><span>Day</span><select name="day">${WEEK_ORDER.map(n => `<option value="${n}" ${n === v.day ? 'selected' : ''}>${DAYS_LONG[n]}</option>`).join('')}</select></label>`;
  openSheet(isNew ? 'Add class' : 'Edit class', `
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(v.subjectId)}</select></label>
    ${dayField}
    <div class="two">
      <label class="field"><span>Starts</span><input type="time" name="start" required value="${esc(v.start)}"></label>
      <label class="field"><span>Ends</span><input type="time" name="end" required value="${esc(v.end)}"></label>
    </div>
    <div class="two">
      <label class="field"><span>Room</span><input name="room" maxlength="40" value="${esc(v.room)}" placeholder="e.g. Lab 3"></label>
      <label class="field"><span>Instructor</span><input name="teacher" maxlength="60" value="${esc(v.teacher)}" placeholder="optional"></label>
    </div>
    <div class="actions">
      <button class="btn primary" type="submit">${isNew ? 'Add class' : 'Save changes'}</button>
      ${isNew ? '' : `<button type="button" class="btn danger-text" data-act="del-class" data-id="${c.id}">Delete class</button>`}
    </div>`, {
    onSubmit: d => {
      if (minsOf(d.end) <= minsOf(d.start)) { toast('End time must be after start time'); return false; }
      const base = { subjectId: d.subjectId, start: d.start, end: d.end, room: d.room.trim(), teacher: d.teacher.trim() };
      if (isNew) {
        const days = WEEK_ORDER.filter(n => d['d_' + n]);
        if (!days.length) { toast('Pick at least one day'); return false; }
        days.forEach(day => S.classes.push({ id: uid(), ...base, day }));
        toast(days.length > 1 ? `Added on ${days.length} days` : 'Class added');
      } else Object.assign(c, base, { day: +d.day });
      save(); render();
    },
  });
}

// ----- Attendance (USTP Student Handbook 2023, Chapter 8) -----
// D/F if absences exceed 17% of the semester's contact hours, or 3 consecutive weeks of unexcused absences.
// 3 instances of tardiness = 1 absence. A semester has at least 18 weeks.
const ATT_TYPES = { absent: 'Absent', late: 'Late', excused: 'Excused' };
const ATT_ICONS = { absent: '❌', late: '⏰', excused: '📄' };
const fmtH = h => `${+(+h).toFixed(1)} h`;

function attendanceStats(sid) {
  const cls = S.classes.filter(c => c.subjectId === sid);
  const weeklyH = cls.reduce((a, c) => a + (minsOf(c.end) - minsOf(c.start)) / 60, 0);
  const meetings = cls.length;
  const avgH = meetings ? weeklyH / meetings : null;
  const totalH = weeklyH * S.settings.semWeeks;
  const limitH = totalH * 0.17;
  const recs = S.attendance.filter(a => a.subjectId === sid);
  const abs = recs.filter(a => a.type === 'absent');
  const late = recs.filter(a => a.type === 'late');
  const exc = recs.filter(a => a.type === 'excused');
  const lateAbs = Math.floor(late.length / 3);
  const sumH = list => list.reduce((a, r) => a + (+r.hours || 0), 0);
  const countedH = sumH(abs) + lateAbs * (avgH || 0) + (S.settings.countExcused ? sumH(exc) : 0);
  const leftH = limitH - countedH;
  const meetingsLeft = avgH ? Math.max(0, Math.floor((leftH + 1e-9) / avgH)) : null;

  // Weeks where every scheduled meeting was an unexcused absence
  let maxRun = 0, curRun = 0;
  if (meetings) {
    const perWeek = {};
    abs.forEach(r => { const k = dayKey(startOfWeek(parseDay(r.date))); perWeek[k] = (perWeek[k] || 0) + 1; });
    const full = Object.keys(perWeek).filter(k => perWeek[k] >= meetings).sort();
    let run = 0, prev = null;
    for (const k of full) {
      const d = parseDay(k);
      run = prev && dayDiff(d, prev) === 7 ? run + 1 : 1;
      maxRun = Math.max(maxRun, run);
      prev = d;
    }
    if (prev && dayDiff(startOfWeek(), prev) <= 7) curRun = run;
  }

  let status;
  if (maxRun >= 3) status = 'over';
  else if (!limitH) status = 'unknown';
  else if (countedH > limitH + 1e-9) status = 'over';
  else if (meetingsLeft === 0) status = 'edge';
  else if (countedH / limitH >= 0.6 || curRun === 2) status = 'warn';
  else status = 'ok';
  return { weeklyH, meetings, avgH, totalH, limitH, countedH, leftH, meetingsLeft, abs: abs.length, late: late.length, exc: exc.length, lateAbs, maxRun, curRun, status };
}

function attendanceMessage(st) {
  if (st.maxRun >= 3) return '⛔ 3 weeks in a row of unexcused absences. Risk of D/F (Dropped with Failure). Talk to your instructor now.';
  if (st.status === 'unknown') return 'Add this class to your Schedule so the app can work out the 17% limit.';
  if (st.status === 'over') return '⛔ Over the 17% limit. Risk of D/F (Dropped with Failure). Talk to your instructor now.';
  if (st.status === 'edge') return '⚠️ At the limit. One more absence puts you over 17%.';
  return `You can miss ${plural(st.meetingsLeft, 'more meeting')} (${fmtH(st.leftH)}) before the limit.`;
}
const attColor = st => ({ over: 'danger', edge: 'danger', warn: 'warn', ok: 'ok', unknown: 'muted' }[st.status]);
function attendanceShort(st) {
  if (st.maxRun >= 3 || st.status === 'over') return 'over the limit';
  if (st.status === 'edge') return 'at the limit';
  if (st.curRun === 2) return '2 weeks absent in a row';
  return `${plural(st.meetingsLeft, 'meeting')} left`;
}

// A folded "how it works" row for rules that used to sit as a paragraph above a page.
const ruleNote = (title, body) => `<details class="rule"><summary><span>ⓘ</span> ${title}<span class="chev">›</span></summary><p>${body}</p></details>`;
function viewAttendance() {
  return ruleNote('How absences are counted', `USTP rule (Student Handbook Ch. 8): absences of more than <b>17%</b> of a subject's contact hours, or <b>3 weeks in a row</b> of unexcused absences, mean <b>D/F</b>. 3 lates = 1 absence. Contact hours = your Schedule × ${S.settings.semWeeks} weeks.`)
    + S.subjects.map(s => {
      const st = attendanceStats(s.id);
      const c = attColor(st);
      const used = st.limitH ? Math.min(100, (st.countedH / st.limitH) * 100) : 0;
      const extra = [];
      if (st.curRun === 2 && st.maxRun < 3) extra.push('⚠️ Absent 2 weeks in a row. A 3rd week means D/F.');
      if (st.late % 3 === 2) extra.push('⏰ 2 lates: 1 more counts as an absence.');
      return `<div class="card" data-act="att-detail" data-id="${s.id}">
        <div class="row"><span class="tag" style="--c:${s.color}">${esc(s.code)}</span><span class="grow small muted ellip">${esc(s.name)}</span><span class="chev">›</span></div>
        <div class="row" style="margin:10px 0 6px;align-items:baseline"><b class="${c}" style="font-size:22px">${fmtH(st.countedH)}</b><span class="small muted">absent of ${st.limitH ? fmtH(st.limitH) + ' allowed (17%)' : '? allowed'}</span></div>
        <div class="bar" style="--c:var(--${c === 'muted' ? 'line' : c})"><i style="width:${used}%"></i></div>
        <p class="small ${st.status === 'ok' || st.status === 'unknown' ? 'muted' : c}" style="margin-top:8px">${attendanceMessage(st)}</p>
        ${extra.map(x => `<p class="small warn" style="margin-top:4px">${x}</p>`).join('')}
        <p class="tiny muted" style="margin-top:6px">${st.abs} absent · ${st.late} late${st.lateAbs ? ` (= ${st.lateAbs} absence${st.lateAbs > 1 ? 's' : ''})` : ''} · ${st.exc} excused</p>
        <div class="btn-row" style="margin-top:10px">${Object.entries(ATT_TYPES).map(([k, l]) => `<button class="btn small" data-act="att-add" data-id="${s.id}" data-type="${k}">+ ${l}</button>`).join('')}</div>
      </div>`;
    }).join('');
}

function meetingHours(sid, dateStr) {
  const day = parseDay(dateStr).getDay();
  const cls = S.classes.filter(c => c.subjectId === sid && c.day === day);
  if (cls.length) return +cls.reduce((a, c) => a + (minsOf(c.end) - minsOf(c.start)) / 60, 0).toFixed(2);
  const st = attendanceStats(sid);
  return st.avgH ? +st.avgH.toFixed(2) : 1.5;
}

const ATT_HINTS = {
  absent: 'Counts toward the 17% limit.',
  late: 'Late = arriving after 25% of the class period has passed (e.g. 30 min of a 1.5-hour class). 3 lates count as 1 absence.',
  excused: 'Illness (medical certificate), natural calamity, or an approved university activity. Keep your proof.',
};

function attendanceForm(sid, type = 'absent') {
  sid = sid || S.subjects[0]?.id;
  const today = dayKey(new Date());
  openSheet('Record attendance', `
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(sid)}</select></label>
    <div class="field"><span>Type</span><div class="picks">${Object.entries(ATT_TYPES).map(([k, l]) => `<label><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}><span>${ATT_ICONS[k]} ${l}</span></label>`).join('')}</div></div>
    <div class="two">
      <label class="field"><span>Date</span><input type="date" name="date" value="${today}" max="${today}" required></label>
      <label class="field" id="hours-field"><span>Hours missed</span><input type="number" name="hours" inputmode="decimal" min="0.25" max="12" step="0.25" value="${meetingHours(sid, today)}"></label>
    </div>
    <p class="hint" id="type-hint"></p>
    <label class="field"><span>Note (optional)</span><input name="note" maxlength="100" placeholder="e.g. medical certificate submitted"></label>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div>`, {
    onMount: f => {
      const E = f.elements;
      const upd = () => {
        const t = E.type.value;
        $('#hours-field', f).hidden = t === 'late';
        E.hours.required = t !== 'late';
        $('#type-hint', f).textContent = ATT_HINTS[t] + (t === 'excused' ? (S.settings.countExcused ? ' Your settings count excused absences toward the limit.' : ' Your settings do not count excused absences toward the limit.') : '');
      };
      const refresh = () => { if (E.date.value) E.hours.value = meetingHours(E.subjectId.value, E.date.value); };
      E.subjectId.addEventListener('change', refresh);
      E.date.addEventListener('change', refresh);
      f.addEventListener('change', e => { if (e.target.name === 'type') upd(); });
      upd();
    },
    onSubmit: d => {
      S.attendance.push({ id: uid(), subjectId: d.subjectId, type: d.type, date: d.date, hours: d.type === 'late' ? 0 : +d.hours || 0, note: d.note.trim() });
      save(); render();
      const st = attendanceStats(d.subjectId);
      toast(st.status === 'over' || st.status === 'edge' ? `⚠️ ${codeOf(d.subjectId)}: ${attendanceShort(st)}` : `${ATT_TYPES[d.type]} recorded`);
    },
  });
}

function attendanceDetail(sid) {
  const s = subj(sid);
  if (!s) return;
  const st = attendanceStats(sid);
  const recs = S.attendance.filter(a => a.subjectId === sid).sort((a, b) => b.date.localeCompare(a.date));
  const counted = r => r.type === 'absent' || (r.type === 'excused' && S.settings.countExcused);
  openSheet(`${s.code} attendance`, `
    <p class="small ${attColor(st) === 'ok' ? 'muted' : attColor(st)}">${attendanceMessage(st)}</p>
    <div class="card" style="background:var(--bg);box-shadow:none;margin-top:12px">
      <div class="gline"><span class="grow small">Contact hours</span><span class="num small">${st.meetings ? `${fmtH(st.weeklyH)}/week × ${S.settings.semWeeks} = ${fmtH(st.totalH)}` : 'not in Schedule'}</span></div>
      <div class="gline"><span class="grow small">Allowed absences (17%)</span><span class="num small">${st.limitH ? fmtH(st.limitH) : '—'}</span></div>
      <div class="gline"><span class="grow small">Counted so far</span><span class="num small ${attColor(st)}">${fmtH(st.countedH)}</span></div>
    </div>
    <div class="btn-row">${Object.entries(ATT_TYPES).map(([k, l]) => `<button type="button" class="btn small" data-act="att-add" data-id="${sid}" data-type="${k}">+ ${l}</button>`).join('')}</div>
    <div class="gperiod"><b>History</b><span class="small muted">${plural(recs.length, 'record')}</span></div>
    ${recs.map(r => `<div class="gline"><span>${ATT_ICONS[r.type]}</span><div class="grow"><b>${ATT_TYPES[r.type]}</b> <span class="small muted">${parseDay(r.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>${r.note ? `<div class="tiny muted ellip">${esc(r.note)}</div>` : ''}</div>
      <span class="num small ${counted(r) ? '' : 'muted'}">${r.type === 'late' ? '—' : fmtH(r.hours)}</span>
      <button type="button" class="x" data-act="att-del" data-id="${r.id}" aria-label="Delete record">✕</button></div>`).join('') || '<p class="small muted">No absences or lates recorded. Keep it up! 🎉</p>'}`);
}

// ----- Progress -----
function viewProgress() {
  const p = UI.progTab;
  const seg = `<div class="seg">${[['grades', 'Grades'], ['capstone', 'Capstone'], ['report', 'Report']].map(([k, l]) => `<button class="${p === k ? 'on' : ''}" data-act="prog-tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  return seg + (p === 'grades' ? viewGrades() : p === 'capstone' ? viewCapstone() : viewReport());
}

function viewGrades() {
  const st = S.settings;
  const G = semesterGPA();
  let html = `<div class="card"><h3>Projected semester GPA</h3>`;
  if (!G) html += `<p class="small muted">Add scores to see your GPA and whether you're on track for the Dean's List.</p>`;
  else {
    html += `<div class="row"><div class="big ${G.allPassing ? (G.honor ? 'ok' : '') : 'danger'}" style="margin:0">${G.gpa.toFixed(2)}</div>
      ${G.honor ? `<span class="chip sm on" style="--c:var(--ok)">🏅 Dean's List · ${G.honor}</span>` : ''}</div>
      <p class="small muted" style="margin-top:4px">${G.honor ? 'On track for the Dean\'s List.'
        : G.level ? `<span class="warn">Your GPA is at ${G.level} level, but the Dean's List also needs at least 85% of the prescribed load: ${G.needUnits} of ${G.prescribed} units. You're enrolled in ${G.enrolled}.</span> (The handbook makes an exception if you've already passed the other subjects for this semester.)`
        : G.allPassing ? `Dean's List needs 1.75 or better (you're ${(G.gpa - 1.75).toFixed(2)} away).` : 'Dean\'s List needs no grade below 3.00 in any subject.'}
      Based on ${G.counted} of ${plural(S.subjects.length, 'subject')} (${G.tu} units).</p>`;
  }
  html += `</div>` + ruleNote('How USTP grades work', `USTP grading (Student Handbook 2023): 3.00 (75%) is the lowest passing grade. 3.25–3.50 is Conditional, 3.75 or lower is Failed. Tap a subject to see scores or edit how it's computed.`);
  html += S.subjects.map(gradeCard).join('');
  return html;
}

function goalLine(sid, n) {
  const rw = remainingWork(sid);
  if (!rw || rw.rem < 1e-9 || (!n && !S.targets[sid])) return '';
  const g = S.targets[sid] || '3.00', x = neededFor(rw, g);
  const what = x <= 0 ? 'already secured ✓' : x > 100 ? 'out of reach now' : `need ${ceil1(x)}% on the rest`;
  return `<button type="button" class="goal" data-act="target-open" data-id="${sid}">🎯 <b>${g === '3.00' ? 'To pass' : 'Goal ' + g}:</b> <span class="${neededClass(x)}">${what}</span> <span class="chev">›</span></button>`;
}

function targetBody(sid) {
  const rw = remainingWork(sid);
  if (!rw) return `<p class="small muted">Set up how this subject is graded first.</p>
    <div class="btn-row"><button type="button" class="btn small primary" data-act="edit-weights" data-id="${sid}">Edit weights</button></div>`;
  if (rw.rem < 1e-9) return `<p>Every component has scores, so there's nothing left to calculate.</p>
    <div class="row"><div class="big ${gradeClass(rw.known)}" style="margin:0">${toPH(rw.known)}</div><span class="small ${gradeClass(rw.known)}" style="font-weight:700">${ustp(rw.known).d} · ${rw.known.toFixed(1)}%</span></div>`;
  const g = S.targets[sid] || '3.00', x = neededFor(rw, g), t = TARGETS.find(o => o.g === g);
  const remPct = Math.round(rw.rem * 100);
  const worst = rw.known, best = rw.known + rw.rem * 100;
  const what = Math.min(100, Math.max(0, x <= 0 ? 75 : x > 100 ? 100 : Math.ceil(x)));
  const headline = x <= 0
    ? `<div class="big ok" style="margin:4px 0">Secured ✓</div><p class="small muted">You'll get at least <b>${g}</b> even with 0% on everything left.</p>`
    : x > 100
      ? `<div class="big danger" style="margin:4px 0">Out of reach</div><p class="small muted">You'd need <b>${ceil1(x)}%</b> on the rest, more than a perfect score. The best you can still get is <b>${toPH(best)}</b>.</p>`
      : `<div class="big ${neededClass(x)}" style="margin:4px 0">${ceil1(x)}%</div><p class="small muted">is the average you need on the remaining <b>${remPct}%</b> of your grade to get <b>${g}</b>${t.d ? ` (${t.d})` : ''}.</p>`;
  return `
    <p class="small muted" style="margin:0 0 8px">Target grade</p>
    <div class="targets">${TARGETS.map(o => `<button type="button" class="chip sm ${o.g === g ? 'on' : ''}" data-act="target-pick" data-id="${sid}" data-v="${o.g}">${o.g}</button>`).join('')}</div>
    <div class="tc-result">${headline}</div>
    <div class="gperiod"><b>What if…</b><span class="small muted">drag to try</span></div>
    <label class="whatif">If I average <b id="tc-what-v">${what}%</b> on the rest
      <input id="tc-what" type="range" min="0" max="100" step="1" value="${what}" aria-label="Average on remaining work">
    </label>
    <p class="small" id="tc-what-out"></p>
    <p class="tiny muted">Still possible: ${toPH(worst)} (0% on the rest) to ${toPH(best)} (100% on the rest).</p>
    <div class="gperiod"><b>All grades</b><span class="small muted">average needed</span></div>
    ${TARGETS.map(o => { const n = neededFor(rw, o.g); return `<div class="gline"><b class="num" style="min-width:42px">${o.g}</b><span class="grow small muted">${o.d}</span><span class="small ${neededClass(n)}" style="font-weight:700">${neededText(n)}</span></div>`; }).join('')}
    <div class="gperiod"><b>Counted as still to come</b><span class="small muted">${remPct}% of grade</span></div>
    ${rw.left.map(l => `<div class="gline"><span class="grow small">${esc(l.period)} · ${esc(l.name)}</span><span class="small muted num">${+l.share.toFixed(1)}%</span></div>`).join('')}
    <p class="hint" style="margin-top:10px">These parts have no scores yet. Parts that already have scores are assumed to stay at their current average. If something is already done but not recorded, add its score for an accurate result.</p>`;
}
function whatIfUpdate(sid, root) {
  const r = $('#tc-what', root), out = $('#tc-what-out', root);
  if (!r || !out) return;
  const rw = remainingWork(sid), v = +r.value;
  $('#tc-what-v', root).textContent = v + '%';
  const p = rw.known + rw.rem * v;
  out.innerHTML = `→ final grade <b class="${gradeClass(p)}">${toPH(p)}</b> <span class="muted">${ustp(p).d} · ${p.toFixed(1)}%</span>`;
  r.style.setProperty('--v', v + '%');
}
function targetCalc(sid) {
  const s = subj(sid);
  if (!s) return;
  openSheet(`${s.code} · what do I need?`, `<div id="tc-body">${targetBody(sid)}</div>`, {
    onMount: f => {
      f.addEventListener('input', e => { if (e.target.id === 'tc-what') whatIfUpdate(sid, f); });
      whatIfUpdate(sid, f);
    },
  });
}

function gradeDetail(sid) {
  const s = subj(sid);
  if (!s) return;
  const items = S.grades.filter(g => g.subjectId === sid);
  const comps = S.components[sid] || [];
  const periods = [...S.settings.periods];
  const orphan = items.filter(g => !periods.includes(g.period));
  const line = g => {
    const pct = g.total ? (g.score / g.total) * 100 : 0;
    return `<div class="gline"><div class="grow"><div class="ellip"><b>${esc(g.label)}</b></div><div class="tiny muted">${esc(g.component)}${g.date ? ' · ' + fmtDate(parseDay(g.date)) : ''}</div></div>
      <div class="num">${+g.score}/${+g.total}<div class="tiny muted">${pct.toFixed(0)}%</div></div>
      <button type="button" class="x" data-act="del-grade" data-id="${g.id}" aria-label="Delete score">✕</button></div>`;
  };
  const og = overallGrade(sid);
  let body = `<div class="row"><div class="big ${gradeClass(og)}" style="margin-top:0">${fmtGrade(og)}</div>${og == null ? '' : `<span class="small ${gradeClass(og)}" style="font-weight:700">${ustp(og).d}</span>`}</div>
    <p class="small muted">Final grade = ${esc(formulaLabel(sid))} · ${+s.units || 0} units</p>
    <p class="small muted">${comps.map(c => `${esc(c.name)} ${+c.weight}%`).join(' · ') || 'No grade components'}</p>
    <div class="btn-row" style="margin-top:12px"><button type="button" class="btn small" data-act="add-grade" data-id="${sid}">+ Add score</button><button type="button" class="btn small" data-act="edit-weights" data-id="${sid}">Edit weights</button><button type="button" class="btn small" data-act="target-open" data-id="${sid}">🎯 What do I need?</button></div>`;
  periods.forEach(p => {
    const list = items.filter(g => g.period === p);
    const pg = periodGrade(sid, p);
    body += `<div class="gperiod"><b>${esc(p)}</b><span class="small muted">${pg == null ? 'no scores' : fmtGrade(pg)}</span></div>`;
    body += list.length ? list.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(line).join('') : '';
  });
  if (orphan.length) body += `<div class="gperiod"><b>Other (not counted)</b></div>${orphan.map(line).join('')}`;
  openSheet(`${s.code} grades`, body);
}

function gradeForm(sid) {
  sid = sid || S.subjects[0]?.id;
  openSheet('Add score', `
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(sid)}</select></label>
    <div class="two">
      <label class="field"><span>Period</span><select name="period">${opts(S.settings.periods, S.settings.periods[0])}</select></label>
      <label class="field"><span>Component</span><select name="component">${compOptions(sid)}</select></label>
    </div>
    <label class="field"><span>Label</span><input name="label" maxlength="60" placeholder="e.g. Quiz 1"></label>
    <div class="two">
      <label class="field"><span>Score</span><input name="score" type="number" inputmode="decimal" step="any" min="0" required></label>
      <label class="field"><span>Out of</span><input name="total" type="number" inputmode="decimal" step="any" min="0.01" required></label>
    </div>
    <label class="field"><span>Date</span><input name="date" type="date" value="${dayKey(new Date())}"></label>
    <div class="actions"><button class="btn primary" type="submit">Save score</button></div>`, {
    onMount: f => {
      f.elements.subjectId.addEventListener('change', () => { f.elements.component.innerHTML = compOptions(f.elements.subjectId.value); });
    },
    onSubmit: d => {
      if (!d.component) { toast('Add grade components first (Edit weights)'); return false; }
      if (+d.score > +d.total && !confirm('The score is higher than the total. Save anyway?')) return false;
      S.grades.push({ id: uid(), subjectId: d.subjectId, period: d.period, component: d.component, label: d.label.trim() || d.component, score: +d.score, total: +d.total, date: d.date });
      save(); toast('Score saved'); render();
    },
  });
}

function weightsForm(sid) {
  const s = subj(sid);
  const row = c => `<div class="wrow" data-old="${esc(c ? c.name : '')}"><input class="wn" value="${esc(c ? c.name : '')}" placeholder="Component" maxlength="40" required><input class="ww" type="number" inputmode="decimal" min="0" step="any" value="${c ? +c.weight : ''}" placeholder="%" required><button type="button" class="x" data-rm aria-label="Remove">✕</button></div>`;
  const per = S.settings.periods;
  const curF = S.formula?.[sid] || '';
  const formulaField = per.length === 2 ? `<label class="field"><span>Final grade formula (agreed with your instructor)</span><select id="wformula">
      <option value="" ${!curF ? 'selected' : ''}>Default from Settings</option>
      <option value="third" ${curF === 'third' ? 'selected' : ''}>⅓ ${esc(per[0])} + ⅔ ${esc(per[1])} (final exam covers whole semester)</option>
      <option value="half" ${curF === 'half' ? 'selected' : ''}>½ ${esc(per[0])} + ½ ${esc(per[1])} (final exam covers topics after midterm)</option>
    </select></label>` : '';
  openSheet(`${s.code} · grade weights`, `
    ${formulaField}
    <p class="hint">Components: how your instructor computes each period's grade. Weights are percentages and should add up to 100.</p>
    <div id="wrows">${(S.components[sid] || []).map(row).join('')}</div>
    <button type="button" class="btn small" id="wadd">+ Add component</button>
    <p id="wsum" class="small" style="margin-top:10px"></p>
    <div class="actions"><button class="btn primary" type="submit">Save weights</button></div>`, {
    onMount: f => {
      const upd = () => {
        const sum = $$('.ww', f).reduce((a, i) => a + (+i.value || 0), 0);
        const p = $('#wsum', f);
        p.textContent = `Total: ${+sum.toFixed(2)}%${Math.abs(sum - 100) < 0.01 ? ' ✓' : ' (should be 100%)'}`;
        p.className = 'small ' + (Math.abs(sum - 100) < 0.01 ? 'ok' : 'warn');
      };
      $('#wadd', f).onclick = () => { $('#wrows', f).insertAdjacentHTML('beforeend', row(null)); upd(); };
      f.addEventListener('click', e => { if (e.target.matches('[data-rm]')) { e.target.closest('.wrow').remove(); upd(); } });
      f.addEventListener('input', upd);
      upd();
    },
    onSubmit: (_, f) => {
      const rows = $$('.wrow', f).map(r => ({ old: r.dataset.old, name: $('.wn', r).value.trim(), weight: +$('.ww', r).value || 0 }));
      if (!rows.length) { toast('Add at least one component'); return false; }
      const names = rows.map(r => r.name.toLowerCase());
      if (names.some((n, i) => !n || names.indexOf(n) !== i)) { toast('Component names must be filled in and different'); return false; }
      rows.forEach(r => { if (r.old && r.old !== r.name) S.grades.forEach(g => { if (g.subjectId === sid && g.component === r.old) g.component = r.name; }); });
      S.components[sid] = rows.map(r => ({ name: r.name, weight: r.weight }));
      const wf = $('#wformula', f);
      if (wf) { S.formula = S.formula || {}; if (wf.value) S.formula[sid] = wf.value; else delete S.formula[sid]; }
      save(); render(); toast('Weights saved');
      setTimeout(() => gradeDetail(sid), 300);
      return false;
    },
  });
}

// ----- Capstone toolkit: project info, defense countdown, chapters, consultations -----
const CH_STATUS = [
  ['todo', 'Not started', 0], ['draft', 'Writing draft', 25], ['review', 'With adviser', 50],
  ['revise', 'Revising', 75], ['approved', 'Approved', 100],
];
const chStatus = k => CH_STATUS.find(x => x[0] === k) || CH_STATUS[0];
const capChapter = id => S.cap.chapters.find(c => c.id === id);
const openRevs = c => c.revs.filter(r => !r.done).length;
const CAP_WITH = ['Adviser', 'Capstone instructor', 'Panel', 'Group meeting', 'Other'];
const CAP_DATE_LABELS = ['Title defense', 'Proposal defense', 'Final defense', 'Manuscript submission', 'Consultation deadline'];
const capColor = () => capstoneSubject()?.color || 'var(--accent)';
const fmtLong = d => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
function capNextDate() {
  const now = new Date();
  return S.cap.dates.filter(x => x.date && parseLocal(x.date) >= now).sort((a, b) => parseLocal(a.date) - parseLocal(b.date))[0] || null;
}
function capManuscriptPct() {
  const ch = S.cap.chapters;
  return ch.length ? Math.round(ch.reduce((a, c) => a + chStatus(c.status)[2], 0) / ch.length) : 0;
}
function capLastConsult() {
  return S.cap.consults.reduce((m, c) => (!m || c.date > m.date ? c : m), null);
}
// Days until a date, counted in calendar days (so 11pm tonight is "today", not "0 days").
function countdown(d) {
  const days = dayDiff(d, new Date());
  return days <= 0 ? { num: '🎓', unit: 'today', text: `Today at ${fmtClock(d)}` }
    : days === 1 ? { num: '1', unit: 'day', text: `Tomorrow at ${fmtClock(d)}` }
    : { num: String(days), unit: 'days', text: `${fmtLong(d)} · ${fmtClock(d)}` };
}
function countdownCard(x, act) {
  const d = parseLocal(x.date), cd = countdown(d), days = dayDiff(d, new Date());
  return `<div class="card cd ${days <= 3 ? 'soon' : ''}" style="--c:${capColor()}" ${act}>
    <div class="cd-num"><b class="${/\d/.test(cd.num) ? 'count' : ''}">${cd.num}</b><span>${cd.unit}</span></div>
    <div class="grow"><div class="tiny muted">${days <= 0 ? 'Happening' : 'Countdown to'}</div><b>${esc(x.label)}</b><div class="small muted">${cd.text}${x.place ? ' · ' + esc(x.place) : ''}</div></div>
    ${act.includes('cap-open') ? '<span class="chev">›</span>' : ''}
  </div>`;
}

function viewCapstone() {
  const cs = capstoneSubject(), col = capColor(), C = S.cap;
  const done = S.capstone.filter(m => m.done).length;
  const approved = C.chapters.filter(c => c.status === 'approved').length;
  const revs = C.chapters.reduce((a, c) => a + openRevs(c), 0);
  const last = capLastConsult();
  const sinceLast = last ? dayDiff(new Date(), parseDay(last.date)) : null;
  const late = sinceLast !== null && sinceLast > 14;
  const now = new Date(), tab = UI.capTab;
  const tabs = `<div class="chips captabs" style="--c:${col}">${[
    ['overview', 'Overview', ''],
    ['chapters', 'Chapters', revs ? `<span class="cl-n">${revs}</span>` : ''],
    ['consults', 'Consults', late ? '<span class="cl-n warn-n">!</span>' : C.consults.length ? `<span class="cl-n">${C.consults.length}</span>` : ''],
  ].map(([k, l, n]) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="cap-tab" data-v="${k}">${l}${n}</button>`).join('')}</div>`;
  let html = tabs;

  if (tab === 'chapters') {
    html += `<div class="card" style="--c:${col}"><h3>Chapters <span class="tiny muted">${approved}/${C.chapters.length} approved</span></h3>
      ${C.chapters.map(c => {
        const [k, label, p] = chStatus(c.status), n = openRevs(c);
        return `<div class="chap" data-act="ch-open" data-id="${c.id}">
          <div class="row"><b class="grow ellip small">${esc(c.name)}</b><span class="st st-${k}">${label}</span></div>
          <div class="bar"><i style="width:${p}%"></i></div>
          <div class="tiny muted">${n ? `<span class="warn">${plural(n, 'revision')} to fix</span>` : c.revs.length ? '✓ All revisions done' : 'No revision notes'}${c.status === 'review' && c.sentAt ? ` · with adviser for ${plural(Math.max(0, dayDiff(now, new Date(c.sentAt))), 'day')}` : ''}</div>
        </div>`;
      }).join('') || '<p class="small muted">No chapters yet. Add one below.</p>'}
      <form class="inline-form" data-form="add-ch"><input name="name" placeholder="Add a chapter or section…" maxlength="80" required><button class="btn small primary" type="submit">Add</button></form>
    </div>
    <p class="hint intro">Tap a chapter to change its status, add revision notes from your adviser or panel, or read how to write it.</p>`;
    return html;
  }

  if (tab === 'consults') {
    const list = [...C.consults].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    html += `<div class="card" style="--c:${col}"><h3>Consultations <button class="link" data-act="cons-add">+ Log</button></h3>
      ${last ? `<p class="small ${late ? 'warn' : 'muted'}" style="margin-bottom:4px">${late ? '⚠️ ' : ''}Last one ${sinceLast <= 0 ? 'today' : sinceLast === 1 ? 'yesterday' : sinceLast + ' days ago'} (${esc(last.with)})${late ? ' · time to check in with your adviser' : ''}</p>` : ''}
      ${list.map(consultRow).join('') || '<p class="small muted">Log each meeting with your adviser: what they said and what you need to do. Action items become tasks. Consultations are often part of your capstone grade, so this is your record.</p>'}
    </div>
    <div class="card"><button class="row-btn" data-act="cg-open" data-id="consult"><span class="ico">📖</span><span class="grow"><b>Tips for consultations</b><small>Make every meeting with your adviser count</small></span><span class="chev">›</span></button></div>`;
    return html;
  }

  // overview: project, quick numbers, guide, dates, milestones
  const pendingTasks = cs ? S.tasks.filter(t => t.subjectId === cs.id && !t.done).length : 0;
  html += `<div class="card" style="--c:${col}">
      <div class="row"><span class="tag">${esc(cs?.code || 'Capstone')}</span><span class="grow"></span><button class="link" data-act="cap-info">Edit</button></div>
      <h2 class="cap-title">${C.title ? esc(C.title) : '<span class="muted">Untitled project</span>'}</h2>
      <p class="small muted">${C.adviser ? 'Adviser: <b style="color:var(--text)">' + esc(C.adviser) + '</b>' : '<button class="link" data-act="cap-info">+ Add your title, adviser and group</button>'}</p>
      ${C.members ? `<p class="tiny muted" style="margin-top:4px">👥 ${esc(C.members)}</p>` : ''}
      <div class="sec" style="margin:14px 0 6px">Manuscript</div>
      <div class="bar"><i style="width:${capManuscriptPct()}%"></i></div>
      <p class="small muted" style="margin-top:6px">${capManuscriptPct()}% · ${approved} of ${plural(C.chapters.length, 'chapter')} approved${cs ? ` · <button class="link" data-act="subj-tasks" data-id="${cs.id}">${plural(pendingTasks, 'pending task')}</button>` : ''}</p>
    </div>
    <div class="stats">
      <button class="stat" data-act="cap-tab" data-v="chapters"><b class="count">${approved}/${C.chapters.length}</b><span>chapters approved</span></button>
      <button class="stat" data-act="cap-tab" data-v="chapters"><b class="count ${revs ? 'warn' : ''}">${revs}</b><span>revisions to fix</span></button>
      <button class="stat" data-act="cap-tab" data-v="consults"><b class="count ${late ? 'warn' : ''}">${C.consults.length}</b><span>${late ? 'consults · overdue' : 'consultations'}</span></button>
    </div>`;
  const ns = cgNextStep();
  html += `<div class="card"><button class="row-btn" data-act="cg-open" data-id="${ns.topic}"><span class="ico">📖</span><span class="grow"><b>Capstone guide</b><small>${ns.label ? 'Next: ' + esc(ns.label) + ' · read the tips' : 'Advice, CITC format rules, defense prep'}</small></span><span class="chev">›</span></button></div>`;

  const next = capNextDate();
  html += next ? countdownCard(next, `data-act="cap-date" data-id="${next.id}"`) : '';
  const dates = [...C.dates].sort((a, b) => parseLocal(a.date) - parseLocal(b.date));
  html += `<div class="card" style="--c:${col}"><h3>Defense & key dates <button class="link" data-act="cap-date-add">+ Add</button></h3>
    ${dates.length ? dates.map(x => {
      const d = parseLocal(x.date), past = d < now;
      return `<div class="kd ${past ? 'past' : ''}" data-act="cap-date" data-id="${x.id}">
        <div class="grow"><b class="small">${esc(x.label)}</b><div class="tiny muted">${fmtLong(d)} · ${fmtClock(d)}${x.place ? ' · ' + esc(x.place) : ''}</div></div>
        <span class="tiny ${past ? 'muted' : ''}">${past ? 'Done' : dayDiff(d, now) <= 0 ? 'Today' : 'in ' + plural(dayDiff(d, now), 'day')}</span>
      </div>`;
    }).join('') : '<p class="small muted">Add your title or proposal defense date to see a countdown here and on Today.</p>'}
  </div>`;

  // milestones: folded away, with progress and the next step on the closed row
  const nextMs = S.capstone.find(m => !m.done);
  html += `<details class="cg ms-card" id="ms-card" style="--c:${col}" ${UI.msOpen ? 'open' : ''}>
      <summary><span class="ico">🏁</span><span class="grow"><b>Milestones</b><small>${S.capstone.length ? (nextMs ? 'Next: ' + esc(nextMs.label) : 'All done 🎉') : 'No milestones yet'}</small></span><span class="cg-n ${S.capstone.length && done === S.capstone.length ? 'ok' : ''}">${done}/${S.capstone.length}</span><span class="chev">›</span></summary>
      <div class="cg-body">
      ${S.capstone.map(m => `<div class="ms ${m.done ? 'done' : ''}">
        <button class="check ${m.done ? 'on' : ''}" data-act="ms-toggle" data-id="${m.id}" aria-label="Toggle milestone"></button>
        <div class="grow"><div class="label">${esc(m.label)}</div>${m.done && m.doneAt ? `<div class="tiny muted">Done ${fmtDate(new Date(m.doneAt))}</div>` : ''}</div>
        <button class="x" data-act="ms-del" data-id="${m.id}" aria-label="Delete milestone">✕</button>
      </div>`).join('') || '<p class="small muted">No milestones yet. Add one below.</p>'}
      <form class="inline-form" data-form="add-ms"><input name="label" placeholder="Add a milestone…" maxlength="80" required><button class="btn small primary" type="submit">Add</button></form>
      </div></details>`;
  return html;
}

function consultTasks(c) { return (c.taskIds || []).map(task).filter(Boolean); }
function consultRow(c) {
  const ts = consultTasks(c), td = ts.filter(t => t.done).length, ch = capChapter(c.chapterId);
  return `<div class="cons" data-act="cons-open" data-id="${c.id}">
    <div class="row"><b class="small">${fmtLong(parseDay(c.date))}</b><span class="tiny muted grow">${esc(c.with)}</span>${ch ? `<span class="tag">${esc(ch.name.split(/\s+[–-]\s+/)[0])}</span>` : ''}</div>
    ${c.feedback ? `<div class="small muted ellip2">${esc(c.feedback)}</div>` : ''}
    ${ts.length ? `<div class="tiny ${td === ts.length ? 'ok' : 'muted'}" style="margin-top:3px">${td === ts.length ? '✓ ' : ''}${td}/${ts.length} action items done</div>` : ''}
  </div>`;
}

function capInfoForm() {
  const C = S.cap;
  openSheet('Capstone project', `
    <label class="field"><span>Project title</span><textarea name="title" rows="2" maxlength="200" placeholder="e.g. SmartQueue: A Web-Based Queueing System for…">${esc(C.title)}</textarea></label>
    <label class="field"><span>Adviser</span><input name="adviser" maxlength="80" value="${esc(C.adviser)}" placeholder="Name of your capstone adviser"></label>
    <label class="field"><span>Group members (optional)</span><input name="members" maxlength="200" value="${esc(C.members)}" placeholder="e.g. Ana, Ben, Carlo"></label>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div>`, {
    onSubmit: d => {
      Object.assign(C, { title: d.title.trim(), adviser: d.adviser.trim(), members: d.members.trim() });
      save(); render(); toast('Project saved');
    },
  });
}

function capDateForm(x) {
  const isNew = !x;
  const v = x || { label: S.cap.dates.length ? 'Proposal defense' : 'Title defense', date: '', place: '' };
  openSheet(isNew ? 'Add a key date' : 'Edit key date', `
    <label class="field"><span>What</span><input name="label" list="cap-labels" required maxlength="80" value="${esc(v.label)}">
      <datalist id="cap-labels">${CAP_DATE_LABELS.map(l => `<option value="${esc(l)}">`).join('')}</datalist></label>
    <label class="field"><span>Date & time</span><input type="datetime-local" name="date" required value="${esc(v.date)}"></label>
    <label class="field"><span>Room / notes (optional)</span><input name="place" maxlength="120" value="${esc(v.place || '')}" placeholder="e.g. CITC Room 301"></label>
    <div class="actions">
      <button class="btn primary" type="submit">${isNew ? 'Add date' : 'Save changes'}</button>
      ${isNew ? '' : `<button type="button" class="btn" data-act="cap-date-ics" data-id="${x.id}">📅 Add to iPhone Calendar (with alarms)</button>
      <button type="button" class="btn danger-text" data-act="cap-date-del" data-id="${x.id}">Delete date</button>`}
    </div>`, {
    onSubmit: d => {
      if (!d.date) { toast('Pick a date and time'); return false; }
      const clean = { label: d.label.trim() || 'Defense', date: d.date, place: d.place.trim() };
      if (isNew) S.cap.dates.push({ id: uid(), ...clean }); else Object.assign(x, clean);
      save(); render(); checkReminders();
      const days = dayDiff(parseLocal(clean.date), new Date());
      toast(days > 0 ? `${clean.label} in ${plural(days, 'day')}` : 'Date saved');
    },
  });
}

function chapterBody(c) {
  const [k] = chStatus(c.status);
  const consults = S.cap.consults.filter(x => x.chapterId === c.id).length;
  const revs = [...c.revs].sort((a, b) => a.done - b.done || b.at - a.at);
  return `<div class="field"><span>Status</span><div class="chips">${CH_STATUS.map(([sk, l]) => `<button type="button" class="chip ${sk === k ? 'on' : ''}" style="--c:${capColor()}" data-act="ch-status" data-id="${c.id}" data-v="${sk}">${l}</button>`).join('')}</div></div>
    <div class="field"><span>Revision notes${c.revs.length ? ` · ${openRevs(c)} to fix` : ''}</span>
      ${revs.map(r => `<div class="rev ${r.done ? 'done' : ''}" style="--c:${capColor()}">
        <button type="button" class="check ${r.done ? 'on' : ''}" data-act="rev-toggle" data-ch="${c.id}" data-id="${r.id}" aria-label="Mark fixed"></button>
        <div class="grow"><div class="txt small">${esc(r.text)}</div><div class="tiny muted">${r.done ? 'Fixed ' + fmtDate(new Date(r.doneAt)) : 'Added ' + fmtDate(new Date(r.at))}</div></div>
        <button type="button" class="x" data-act="rev-del" data-ch="${c.id}" data-id="${r.id}" aria-label="Delete note">✕</button>
      </div>`).join('') || '<p class="small muted" style="margin:0 2px 8px">Write down what your adviser or panel wants changed, then tick each one off as you fix it.</p>'}
      <div class="inline-form" style="margin-top:6px"><input name="rev" maxlength="300" placeholder="e.g. Add 3 more local studies to RRL" enterkeyhint="done"><button class="btn small primary" type="submit">Add</button></div>
    </div>
    ${consults ? `<p class="tiny muted">${plural(consults, 'consultation')} logged about this chapter.</p>` : ''}
    <label class="field" style="margin-top:12px"><span>Chapter name</span><input name="name" maxlength="80" value="${esc(c.name)}"></label>
    <div class="actions">
      ${cgChapterTopic(c) ? `<button type="button" class="btn" data-act="cg-open" data-id="${cgChapterTopic(c)}">📖 How to write this chapter</button>` : ''}
      <button type="button" class="btn" data-act="ch-done">Done</button>
      <button type="button" class="btn danger-text" data-act="ch-del" data-id="${c.id}">Delete chapter</button>
    </div>`;
}
function chapterSheet(c) {
  openSheet(c.name, chapterBody(c), {
    onSubmit: (d, f) => {
      const name = d.name.trim();
      if (name && name !== c.name) { c.name = name; $('#sheet .sheet-head h2').textContent = name; }
      const text = (d.rev || '').trim();
      if (text) c.revs.push({ id: uid(), text, done: false, at: Date.now(), doneAt: null });
      c.updatedAt = Date.now();
      save(); render(); refreshChapter(c);
      if (text) $('input[name=rev]', f)?.focus();
      return false;
    },
  });
}
function refreshChapter(c) { const b = $('#sheet .sheet-body'); if (b && document.body.classList.contains('sheet-open') && $('#sheet [data-act="ch-del"]')?.dataset.id === c.id) b.innerHTML = chapterBody(c); }

function consultForm(c) {
  const isNew = !c;
  const v = c || { date: dayKey(new Date()), with: 'Adviser', chapterId: '', feedback: '' };
  const ts = c ? consultTasks(c) : [];
  const due = new Date(); due.setDate(due.getDate() + 7);
  openSheet(isNew ? 'Log consultation' : 'Consultation', `
    <div class="two">
      <label class="field"><span>Date</span><input type="date" name="date" required value="${esc(v.date)}"></label>
      <label class="field"><span>With</span><select name="with">${opts(CAP_WITH, v.with)}</select></label>
    </div>
    <label class="field"><span>About</span><select name="chapterId"><option value="">General / whole project</option>${S.cap.chapters.map(ch => `<option value="${ch.id}" ${ch.id === v.chapterId ? 'selected' : ''}>${esc(ch.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Feedback / what was discussed</span><textarea name="feedback" rows="4" maxlength="2000" placeholder="What did your adviser say?">${esc(v.feedback)}</textarea></label>
    ${ts.length ? `<div class="field"><span>Action items</span>${ts.map(t => `<div class="rev ${t.done ? 'done' : ''}" style="--c:${colorOf(t.subjectId)}">
        <button type="button" class="check ${t.done ? 'on' : ''}" data-act="cons-task" data-cons="${c.id}" data-id="${t.id}" aria-label="Toggle done"></button>
        <div class="grow"><div class="txt small">${esc(t.title)}</div><div class="tiny muted">${t.done ? '✓ Done' : t.due ? fmtDue(parseLocal(t.due)) : 'No due date'}</div></div>
      </div>`).join('')}</div>` : ''}
    <label class="field"><span>${ts.length ? 'Add more action items' : 'Action items'} (one per line → added as ${esc(capstoneSubject()?.code || 'Capstone')} tasks)</span><textarea name="actions" rows="3" maxlength="2000" placeholder="Revise objectives in Ch. 1&#10;Find 5 related systems"></textarea></label>
    <label class="field"><span>Action items due</span><input type="date" name="due" value="${dayKey(due)}"></label>
    <label class="field check-row"><input type="checkbox" name="asRevs" value="yes" ${v.chapterId || isNew ? 'checked' : ''}> <span>If a chapter is picked above, also add them as its revision notes</span></label>
    <div class="actions">
      <button class="btn primary" type="submit">${isNew ? 'Save consultation' : 'Save changes'}</button>
      ${isNew ? '' : `<button type="button" class="btn danger-text" data-act="cons-del" data-id="${c.id}">Delete consultation</button>`}
    </div>`, {
    onSubmit: d => {
      if (!d.date) { toast('Pick the date'); return false; }
      const items = d.actions.split('\n').map(s => s.trim().replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);
      const sid = capstoneSubject()?.id || S.subjects[0]?.id;
      if (items.length && !sid) { toast('Add a subject first'); return false; }
      const rec = c || { id: uid(), taskIds: [], createdAt: Date.now() };
      Object.assign(rec, { date: d.date, with: d.with, chapterId: d.chapterId, feedback: d.feedback.trim() });
      const ch = capChapter(d.chapterId);
      items.forEach(title => {
        const t = { id: uid(), title: title.slice(0, 140), subjectId: sid, type: 'Project', priority: 'med', due: d.due ? d.due + 'T23:59' : '',
          notes: `From ${rec.with.toLowerCase()} consultation on ${fmtLong(parseDay(rec.date))}${ch ? ' · ' + ch.name : ''}`, done: false, doneAt: null, createdAt: Date.now(), consultId: rec.id };
        S.tasks.push(t); rec.taskIds.push(t.id);
        if (ch && d.asRevs === 'yes') ch.revs.push({ id: uid(), text: title.slice(0, 300), done: false, at: Date.now(), doneAt: null, taskId: t.id });
      });
      if (isNew) S.cap.consults.push(rec);
      save(); render(); checkReminders();
      toast(items.length ? `Saved · ${plural(items.length, 'task')} added` : 'Consultation saved');
    },
  });
}

// A task made from a consultation action item and its revision note tick off together.
function syncRevFromTask(t) {
  for (const c of S.cap.chapters) for (const r of c.revs) if (r.taskId === t.id && r.done !== t.done) { r.done = t.done; r.doneAt = t.doneAt; }
}

function viewReport() {
  const w = weekStats(0), lw = weekStats(-1), st = streaks();
  const delta = (a, b, fmt = x => x) => {
    if (!b && !a) return '';
    const d = a - b;
    return `<small class="${d >= 0 ? 'ok' : 'danger'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}</small>`;
  };
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = startOfDay(new Date()); d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const minutes = S.sessions.filter(s => dayKey(new Date(s.at)) === k).reduce((a, s) => a + s.minutes, 0);
    const tasks = S.tasks.filter(t => t.done && t.doneAt && dayKey(new Date(t.doneAt)) === k).length;
    days.push({ d, minutes, tasks, today: i === 0 });
  }
  const maxM = Math.max(30, ...days.map(x => x.minutes));
  const maxSubj = Math.max(1, ...S.subjects.map(s => w.per[s.id].minutes));
  const now = new Date();
  const pending = S.tasks.filter(t => !t.done && t.due);
  const next7 = pending.filter(t => { const d = parseLocal(t.due); return d >= now && d - now < 7 * DAY_MS; }).length;
  const overdue = pending.filter(t => parseLocal(t.due) < now).length;
  const endShown = new Date(w.end - 1);
  return `<p class="hint intro">Week of ${fmtDate(w.start)} – ${fmtDate(endShown)} · ▲▼ = change from last week</p>
    <div class="stats">
      <div class="stat"><b class="count">${w.done}</b><span>${w.done === 1 ? 'task' : 'tasks'} done</span>${delta(w.done, lw.done)}</div>
      <div class="stat"><b>${fmtMin(w.minutes)}</b><span>focus time</span>${delta(w.minutes, lw.minutes, fmtMin)}</div>
      <div class="stat"><b class="count">${w.onTimePct == null ? '—' : w.onTimePct + '%'}</b><span>on time</span></div>
    </div>
    <div class="card"><h3>Streak</h3><div class="row"><div class="grow"><div class="big" style="margin:0"><span class="${st.cur ? 'flame' : ''}">🔥</span> <span class="count">${st.cur}</span></div><div class="small muted">${st.cur === 1 ? 'day' : 'days'} in a row</div></div><div class="grow"><div class="big" style="margin:0">🏆 <span class="count">${st.best}</span></div><div class="small muted">best streak</div></div></div></div>
    ${barChart(days, maxM)}
    ${lineChart()}
    <div class="card"><h3>By subject · this week</h3>${S.subjects.map(s => `<div class="subj" style="--c:${s.color}">
      <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow small muted">${plural(w.per[s.id].done, 'task')} · ${fmtMin(w.per[s.id].minutes)} focus</span></div>
      <div class="bar"><i style="width:${(w.per[s.id].minutes / maxSubj) * 100}%"></i></div></div>`).join('')}</div>
    <div class="card"><h3>Looking ahead</h3>
      <p>${plural(next7, 'task')} due in the next 7 days${overdue ? ` · <span class="danger">${overdue} overdue</span>` : ''}</p>
      <p class="small muted">${w.sessions ? `${plural(w.sessions, 'focus session')} this week. Keep it up!` : 'Try one 25-minute focus session today.'}</p>
    </div>`;
}

function barChart(days, maxM) {
  const total = days.reduce((a, x) => a + x.minutes, 0);
  const top = Math.ceil(maxM / 30) * 30, lines = [1, .75, .5, .25, 0];
  return `<div class="card cc"><div class="cc-head"><span class="cc-k">Focus time<br>last 7 days</span><b class="cc-big">${hrMin(total)}</b></div>
    <div class="bars">${lines.map(l => `<i class="gl" style="bottom:calc(22px + ${l} * (100% - 22px))"><em>${Math.round(top * l)}</em></i>`).join('')}
      ${days.map((x, i) => `<div class="bcol ${x.today ? 'today' : ''}"><i style="height:${(x.minutes / top) * 100}%;--d:${i * 60}ms" title="${fmtMin(x.minutes)}"></i><span>${x.today ? 'TODAY' : DAYS[x.d.getDay()].toUpperCase()}</span></div>`).join('')}</div>
    <p class="cc-foot">${plural(days.reduce((a, x) => a + x.tasks, 0), 'task')} completed in the last 7 days · scale in minutes</p></div>`;
}
// Smooth line through the points (Catmull-Rom turned into Bezier curves).
function smoothPath(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}
function lineChart() {
  const weeks = [];
  for (let i = 7; i >= 0; i--) { const w = weekStats(-i); weeks.push({ n: w.done, start: w.start }); }
  const max = Math.max(4, ...weeks.map(w => w.n));
  const W = 320, H = 120, padX = 12, top = 26, bot = 100;
  const pts = weeks.map((w, i) => [+(padX + i * (W - 2 * padX) / 7).toFixed(1), +(bot - (w.n / max) * (bot - top)).toFixed(1)]);
  const line = smoothPath(pts), last = pts[pts.length - 1];
  const total = weeks.reduce((a, w) => a + w.n, 0), prev = weeks[6].n, cur = weeks[7].n;
  const tip = Math.min(Math.max(last[0] - 34, 0), W - 68);
  return `<div class="card cc"><div class="cc-head"><span class="cc-k">Tasks done<br>last 8 weeks</span><b class="cc-big">${total}<small>TASKS</small></b></div>
    <p class="cc-delta ${cur >= prev ? 'ok' : 'danger'}">${cur >= prev ? '▲' : '▼'} ${Math.abs(cur - prev)} vs last week</p>
    <svg class="line" viewBox="0 0 ${W} ${H + 14}" aria-label="Tasks done per week for the last 8 weeks">
      <defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#ff3b6b"/><stop offset="1" stop-color="#ff9f0a"/></linearGradient>
        <linearGradient id="lf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5e57" stop-opacity=".22"/><stop offset="1" stop-color="#ff5e57" stop-opacity="0"/></linearGradient></defs>
      <path d="${line} L${last[0]},${bot} L${pts[0][0]},${bot} Z" fill="url(#lf)" class="l-area"/>
      <path d="${line}" class="l-line" pathLength="100"/>
      <line x1="${last[0]}" x2="${last[0]}" y1="${last[1]}" y2="${bot}" class="l-drop"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="5" class="l-dot"/>
      <g class="l-tip"><rect x="${tip}" y="${Math.max(last[1] - 30, 0)}" width="68" height="20" rx="6"/><text x="${tip + 34}" y="${Math.max(last[1] - 30, 0) + 14}" text-anchor="middle">${plural(cur, 'task')}</text></g>
      ${weeks.map((w, i) => `<text class="l-x" x="${pts[i][0]}" y="${H + 10}" text-anchor="middle">${i === 7 ? 'NOW' : fmtDate(w.start)}</text>`).join('')}
    </svg></div>`;
}

// ----- More -----
function viewMore() {
  const lb = S.settings.lastBackup;
  const groups = [
    ['Study', [
      ['notes', '📝', 'Notes', `${plural(S.notes.length, 'note')} · class notes & whiteboard photos`],
      ['focus', '⏱️', 'Focus timer', 'Pomodoro study sessions'],
      ['resources', '📚', 'Study resources', 'Free books, courses & videos per subject'],
      ['tools', '🧮', 'Networking tools', 'Subnet calculator, practice quiz & IT325 flashcards'],
      ['capguide', '📖', 'Capstone guide', 'Advice, CITC format rules, defense prep, calculators'],
    ]],
    ['Connected', [
      ['gc', '🏫', 'Google Classroom', S.gc.clientId ? gcStatus() : 'Import assignments automatically'],
    ]],
    ['App', [
      ['settings', '⚙️', 'Settings', 'Subjects, grading, PIN lock, theme'],
      ['backup', '💾', 'Backup & restore', lb ? 'Last backup ' + fmtDate(new Date(lb)) : 'No backup yet'],
      ['about', '🔒', 'Privacy', 'Where your data is stored'],
    ]],
  ];
  const tint = { notes: '#ff9f0a', focus: '#ff375f', resources: '#30b0c7', tools: '#5e5ce6', capguide: '#34c759', gc: '#0a84ff', settings: '#8e8e93', backup: '#007aff', about: '#30d158' };
  return groups.map(([g, items]) => `<div class="sec">${g}</div><div class="card">${items.map(([v, i, t, d]) => `<button class="row-btn" ${v === 'gc' ? 'data-act="gc-open"' : `data-act="go" data-go="${v}"`}><span class="ico" style="--c:${tint[v]}">${i}</span><span class="grow"><b>${t}</b><small>${esc(d)}</small></span><span class="chev">›</span></button>`).join('')}</div>`).join('') +
    `<p class="tiny muted" style="text-align:center">SemTrack v${APP_VERSION} · works offline</p>`;
}

// ----- Class info cards -----
// Normalises a pasted link; returns null if it isn't a usable http(s) URL.
function cleanUrl(raw) {
  let url = String(raw || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null; return u.href; } catch { return null; }
}
const infoOf = s => s.info || {};
// The Classroom link: what the user typed, else the class mapped during Classroom sync.
function classroomLink(s) {
  if (infoOf(s).gcLink) return infoOf(s).gcLink;
  const cid = Object.keys(S.gc.map).find(k => S.gc.map[k] === s.id);
  return (cid && S.gc.courses[cid]?.link) || '';
}
const meetingsOf = sid => S.classes.filter(c => c.subjectId === sid).sort((a, b) => WEEK_ORDER.indexOf(a.day) - WEEK_ORDER.indexOf(b.day) || minsOf(a.start) - minsOf(b.start));

function viewClassInfo() {
  if (!S.subjects.length) return emptyState('📇', 'No subjects yet', 'Add your subjects in Settings first.');
  return `<p class="hint intro">Your instructors, rooms, consultation hours and class links in one place. Tap <b>Edit</b> on a subject to fill it in during the first week.</p>` +
    S.subjects.map(s => {
      const i = infoOf(s), ms = meetingsOf(s.id);
      const teacher = i.instructor || ms.find(c => c.teacher)?.teacher || '';
      const gc = classroomLink(s);
      const rows = [
        teacher && ['👤', 'Instructor', esc(teacher)],
        i.contact && ['✉️', 'Contact', esc(i.contact)],
        i.consult && ['🕐', 'Consultation', esc(i.consult)],
        ms.length && ['📍', 'Schedule', ms.map(c => `${DAYS[c.day]} ${fmtHM(c.start)}–${fmtHM(c.end)}${c.room ? ' · ' + esc(c.room) : ''}`).join('<br>')],
        i.notes && ['📝', 'Notes', esc(i.notes).replace(/\n/g, '<br>')],
      ].filter(Boolean);
      const links = [
        gc && `<a class="btn small" href="${esc(gc)}" target="_blank" rel="noopener noreferrer">🏫 Classroom</a>`,
        i.chatLink && `<a class="btn small" href="${esc(i.chatLink)}" target="_blank" rel="noopener noreferrer">💬 Group chat</a>`,
        i.otherLink && `<a class="btn small" href="${esc(i.otherLink)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(i.otherLabel || 'Link')}</a>`,
      ].filter(Boolean);
      return `<div class="card ci" style="--c:${s.color}">
        <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow"></span><button class="link small" data-act="ci-edit" data-id="${s.id}">Edit</button></div>
        <b class="ci-name">${esc(s.name)}</b>
        ${rows.length ? rows.map(([ico, l, v]) => `<div class="ci-row"><span class="ci-ico">${ico}</span><div class="grow"><div class="tiny muted">${l}</div><div class="small">${v}</div></div></div>`).join('')
          : `<p class="small muted" style="margin-top:6px"><button class="link" data-act="ci-edit" data-id="${s.id}">+ Add instructor, room and links</button></p>`}
        ${links.length ? `<div class="ci-links">${links.join('')}</div>` : ''}
        <div class="ci-quick">
          <button class="chip sm" data-act="subj-tasks" data-id="${s.id}">✅ Tasks</button>
          <button class="chip sm" data-act="ci-notes" data-id="${s.id}">📝 Notes</button>
          <button class="chip sm" data-act="ci-res" data-id="${s.id}">📚 Resources</button>
        </div>
      </div>`;
    }).join('');
}

function classInfoForm(s) {
  const i = infoOf(s);
  const fromSync = !i.gcLink && classroomLink(s);
  openSheet(`${s.code} class info`, `
    <label class="field"><span>Instructor</span><input name="instructor" maxlength="80" value="${esc(i.instructor || '')}" placeholder="${esc(meetingsOf(s.id).find(c => c.teacher)?.teacher || 'e.g. Engr. Dela Cruz')}"></label>
    <label class="field"><span>Contact (optional)</span><input name="contact" maxlength="120" value="${esc(i.contact || '')}" placeholder="How they want to be reached, e.g. Messenger"></label>
    <label class="field"><span>Consultation hours</span><input name="consult" maxlength="120" value="${esc(i.consult || '')}" placeholder="e.g. Tue & Thu 3–5 PM, Faculty Room"></label>
    <label class="field"><span>Google Classroom link${fromSync ? ' (found from sync)' : ''}</span><input name="gcLink" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" value="${esc(i.gcLink || '')}" placeholder="${fromSync ? esc(fromSync) : 'https://classroom.google.com/c/…'}"></label>
    <label class="field"><span>Group chat link</span><input name="chatLink" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" value="${esc(i.chatLink || '')}" placeholder="e.g. https://m.me/j/…"></label>
    <div class="two">
      <label class="field"><span>Other link name</span><input name="otherLabel" maxlength="30" value="${esc(i.otherLabel || '')}" placeholder="e.g. Slides"></label>
      <label class="field"><span>Other link</span><input name="otherLink" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="300" value="${esc(i.otherLink || '')}" placeholder="https://…"></label>
    </div>
    <label class="field"><span>Notes (optional)</span><textarea name="notes" rows="3" maxlength="1000" placeholder="Grading policy, uniform days, requirements…">${esc(i.notes || '')}</textarea></label>
    <p class="tiny muted">Room and time come from Classes → Week.</p>
    <div class="actions"><button class="btn primary" type="submit">Save</button></div>`, {
    onSubmit: d => {
      const links = {};
      for (const k of ['gcLink', 'chatLink', 'otherLink']) {
        const u = cleanUrl(d[k]);
        if (u === null) { toast('One of the links doesn’t look right'); return false; }
        links[k] = u;
      }
      s.info = { instructor: d.instructor.trim(), contact: d.contact.trim(), consult: d.consult.trim(), notes: d.notes.trim(), otherLabel: d.otherLabel.trim(), ...links };
      save(); render(); toast('Class info saved');
    },
  });
}

// ----- Classes (Google Classroom style): class cards → class page -----
function nextMeeting(sid) {
  const ms = meetingsOf(sid);
  if (!ms.length) return null;
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  for (let add = 0; add < 8; add++) {
    const day = (now.getDay() + add) % 7;
    const c = ms.filter(m => m.day === day).sort((a, b) => minsOf(a.start) - minsOf(b.start))
      .find(m => add > 0 || minsOf(m.end) > nowMin);
    if (c) {
      const live = add === 0 && minsOf(c.start) <= nowMin;
      return { c, text: live ? `Now until ${fmtHM(c.end)}` : `${add === 0 ? 'Today' : add === 1 ? 'Tomorrow' : DAYS[day]} ${fmtHM(c.start)}`, live };
    }
  }
  return null;
}
const teacherOf = s => infoOf(s).instructor || meetingsOf(s.id).find(c => c.teacher)?.teacher || '';
const isNetSubject = s => /IT325/i.test(s.code) || /network/i.test(s.name);

function classesGrid() {
  if (!S.subjects.length) return emptyState('🏫', 'No classes yet', 'Add your subjects in More → Settings.');
  return `<div class="cgrid">${S.subjects.map(s => {
    const nm = nextMeeting(s.id), t = teacherOf(s);
    const pend = S.tasks.filter(x => x.subjectId === s.id && !x.done);
    const over = pend.filter(x => x.due && parseLocal(x.due) < new Date()).length;
    const due = pend.filter(x => x.due).sort(byDue)[0];
    const g = overallGrade(s.id);
    return `<div class="ccard" style="--c:${s.color}" data-act="class-open" data-id="${s.id}">
      <div class="cbanner">
        <b class="ellip2">${esc(s.name)}</b>
        <span class="small">${esc(s.code)}${t ? ' · ' + esc(t) : ''}</span>
        <span class="cinit" aria-hidden="true">${esc(s.code.replace(/\D+/g, '').slice(-3) || s.code.slice(0, 2))}</span>
      </div>
      <div class="cbody">
        ${due ? `<div class="small ellip">${parseLocal(due.due) < new Date() ? '<span class="danger">Overdue:</span>' : `<span class="muted">Due ${esc(fmtDue(parseLocal(due.due)))}:</span>`} ${esc(due.title)}</div>` : '<div class="small muted">No work due 🎉</div>'}
        <div class="cmeta tiny muted">
          ${nm ? `<span class="${nm.live ? 'ok' : ''}">${nm.live ? '● ' : '🕐 '}${esc(nm.text)}${nm.c.room ? ' · ' + esc(nm.c.room) : ''}</span>` : '<span>No schedule yet</span>'}
          <span class="grow"></span>
          ${over ? `<span class="cbadge danger">${over} overdue</span>` : pend.length ? `<span class="cbadge">${pend.length} to do</span>` : ''}
          ${g != null ? `<b class="${gradeClass(g)}">${fmtGrade(g, true)}</b>` : ''}
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;
}

function classBanner(s) {
  const t = teacherOf(s), nm = nextMeeting(s.id), gc = classroomLink(s), i = infoOf(s);
  const links = [
    gc && `<a class="bchip" href="${esc(gc)}" target="_blank" rel="noopener noreferrer">🏫 Classroom</a>`,
    i.chatLink && `<a class="bchip" href="${esc(i.chatLink)}" target="_blank" rel="noopener noreferrer">💬 Group chat</a>`,
    i.otherLink && `<a class="bchip" href="${esc(i.otherLink)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(i.otherLabel || 'Link')}</a>`,
  ].filter(Boolean);
  return `<div class="cbanner big" style="--c:${s.color}">
    <b>${esc(s.name)}</b>
    <span class="small">${esc(s.code)} · ${plural(s.units ?? 3, 'unit')}${t ? ' · ' + esc(t) : ''}</span>
    ${nm ? `<span class="small">${nm.live ? '● ' : '🕐 '}${esc(nm.text)}${nm.c.room ? ' · ' + esc(nm.c.room) : ''}</span>` : ''}
    ${links.length ? `<div class="blinks">${links.join('')}</div>` : ''}
  </div>`;
}

function classStream(s) {
  const now = new Date();
  const pend = S.tasks.filter(t => t.subjectId === s.id && !t.done).sort(byDue);
  const anns = S.gc.inbox.filter(a => a.sid === s.id).sort((a, b) => b.at - a.at);
  const notes = S.notes.filter(n => n.subjectId === s.id).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
  const st = attendanceStats(s.id);
  const recent = S.tasks.filter(t => t.subjectId === s.id && t.done && t.doneAt && now - t.doneAt < 14 * DAY_MS).sort((a, b) => b.doneAt - a.doneAt).slice(0, 3);
  let html = `<div class="card upcoming"><h3>Upcoming <button class="link" data-act="class-tab" data-v="work">See all</button></h3>
    ${pend.length ? pend.slice(0, 3).map(taskItem).join('') : '<p class="small muted">Nothing due soon. Tap + to add a task.</p>'}
  </div>`;
  const tools = [
    capstoneSubject()?.id === s.id && `<button class="row-btn" data-act="cap-open"><span class="ico">🎓</span><span class="grow"><b>Capstone toolkit</b><small>Chapters, consultations, defense countdown</small></span><span class="chev">›</span></button>`,
    capstoneSubject()?.id === s.id && `<button class="row-btn" data-act="cg-open" data-id="overview"><span class="ico">📖</span><span class="grow"><b>Capstone guide</b><small>Advice, CITC format rules, defense prep</small></span><span class="chev">›</span></button>`,
    isNetSubject(s) && `<button class="row-btn" data-act="go" data-go="tools"><span class="ico">🧮</span><span class="grow"><b>Networking tools</b><small>Subnet calculator, practice quiz, flashcards</small></span><span class="chev">›</span></button>`,
    `<button class="row-btn" data-act="ci-res" data-id="${s.id}"><span class="ico">📚</span><span class="grow"><b>Study resources</b><small>Free books, courses & videos</small></span><span class="chev">›</span></button>`,
  ].filter(Boolean);
  html += `<div class="card">${tools.join('')}</div>`;
  if (anns.length) html += `<div class="sec">Classroom announcements</div>` + anns.map(a => `<div class="card ann" style="--c:${s.color}">
      <div class="row"><span class="ann-av">📢</span><div class="grow"><b class="small">${esc(teacherOf(s) || 'Your teacher')}</b><div class="tiny muted">${fmtDate(new Date(a.at))}</div></div></div>
      <div class="ann-text">${esc(a.text)}</div>
      <div class="btn-row"><button class="btn small primary" data-act="gc-ann-task" data-id="${esc(a.id)}">+ Add as task</button>${a.link ? `<a class="btn small" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}<button class="btn small" data-act="cl-ann-dismiss" data-id="${esc(a.id)}">Dismiss</button></div>
    </div>`).join('');
  if (st.status !== 'unknown' || S.attendance.some(r => r.subjectId === s.id)) html += `<div class="card alert ${st.status === 'ok' ? 'info' : st.status === 'warn' ? 'warn' : ''}" data-act="att-detail" data-id="${s.id}"><span class="ico">📋</span><div class="grow"><b>Attendance</b><div class="small muted">${attendanceShort(st)}</div></div><span class="chev">›</span></div>`;
  html += `<div class="card"><h3>Notes <button class="link" data-act="ci-notes" data-id="${s.id}">See all</button></h3>
    ${notes.length ? notes.map(n => `<div class="srow" data-act="edit-note" data-id="${n.id}"><span>📝</span><span class="grow small ellip">${esc(n.title || 'Untitled')}</span><span class="tiny muted">${fmtDate(new Date(n.updatedAt))}</span></div>`).join('')
      : `<p class="small muted">No notes yet. <button class="link" data-act="cl-note" data-id="${s.id}">Write one</button></p>`}
  </div>`;
  if (recent.length) html += `<div class="card"><h3>Recently finished</h3>${recent.map(taskItem).join('')}</div>`;
  return html;
}

function classWork(s) {
  const all = S.tasks.filter(t => t.subjectId === s.id);
  const pend = all.filter(t => !t.done).sort(byDue);
  const done = all.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const now = new Date();
  const groups = [
    ['Overdue', pend.filter(t => t.due && parseLocal(t.due) < now)],
    ['This week', pend.filter(t => t.due && parseLocal(t.due) >= now && parseLocal(t.due) - now < 7 * DAY_MS)],
    ['Later', pend.filter(t => t.due && parseLocal(t.due) - now >= 7 * DAY_MS)],
    ['No due date', pend.filter(t => !t.due)],
  ].filter(([, l]) => l.length);
  if (!all.length) return emptyState('📚', 'No classwork yet', 'Tap + to add an assignment, quiz or project for this class.');
  let html = groups.map(([l, list]) => `<div class="sec ${l === 'Overdue' ? 'danger' : ''}">${l} · ${list.length}</div><div class="card">${list.map(taskItem).join('')}</div>`).join('')
    || '<div class="card"><p class="small muted">All caught up 🎉</p></div>';
  if (done.length) {
    const shown = UI.classAllDone ? done : done.slice(0, 5);
    html += `<div class="sec">Done · ${done.length}</div><div class="card">${shown.map(taskItem).join('')}
      ${done.length > 5 ? `<button class="btn link" data-act="cl-done-all">${UI.classAllDone ? 'Show fewer' : `Show all ${done.length}`}</button>` : ''}</div>`;
  }
  return html;
}

function gradeCard(s) {
  const st = S.settings, o = overallGrade(s.id);
  const n = S.grades.filter(g => g.subjectId === s.id).length;
  const desc = o == null ? '' : ustp(o).d;
  return `<div class="card" style="--c:${s.color}" data-act="grade-detail" data-id="${s.id}">
      <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow small muted ellip">${esc(s.name)}</span><span class="chev">›</span></div>
      <div class="row"><div class="big ${gradeClass(o)}">${fmtGrade(o)}</div>${desc ? `<span class="small ${gradeClass(o)}" style="font-weight:700">${desc}</span>` : ''}</div>
      <div class="bar"><i style="width:${Math.min(100, o || 0)}%"></i></div>
      <div class="chips" style="margin-top:10px">${st.periods.map(pr => { const g = periodGrade(s.id, pr); return `<span class="chip sm">${esc(pr)}: ${g == null ? '—' : fmtGrade(g, true)}</span>`; }).join('')}</div>
      <div class="tiny muted" style="margin-top:8px">${n ? plural(n, 'score') + ' recorded' : 'No scores yet. Tap + to add one'}</div>
      ${goalLine(s.id, n)}
    </div>`;
}
function classGrades(s) {
  const list = S.grades.filter(g => g.subjectId === s.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return gradeCard(s) + `<div class="card"><h3>Scores <button class="link" data-act="grade-detail" data-id="${s.id}">Details & weights</button></h3>
    ${list.length ? list.slice(0, 8).map(g => `<div class="srow"><span class="grow small ellip"><b>${esc(g.label)}</b> <span class="muted">· ${esc(g.period)} · ${esc(g.component)}</span></span><b class="small ${gradeClass(g.total ? (g.score / g.total) * 100 : null)}">${+g.score}/${+g.total}</b></div>`).join('')
      : '<p class="small muted">Tap + to record a quiz, lab or exam score.</p>'}
  </div>`;
}

function classInfoTab(s) {
  const i = infoOf(s), ms = meetingsOf(s.id), t = teacherOf(s);
  const rows = [
    ['👤', 'Instructor', t ? esc(t) : '<span class="muted">Not set</span>'],
    ['✉️', 'Contact', i.contact ? esc(i.contact) : '<span class="muted">Not set</span>'],
    ['🕐', 'Consultation hours', i.consult ? esc(i.consult) : '<span class="muted">Not set</span>'],
    ['📍', 'Schedule', ms.length ? ms.map(c => `${DAYS[c.day]} ${fmtHM(c.start)}–${fmtHM(c.end)}${c.room ? ' · ' + esc(c.room) : ''}`).join('<br>') : '<span class="muted">Add it in Classes → Week</span>'],
    i.notes && ['📝', 'Notes', esc(i.notes).replace(/\n/g, '<br>')],
  ].filter(Boolean);
  return `<div class="card ci" style="--c:${s.color}">
      <h3>About this class <button class="link" data-act="ci-edit" data-id="${s.id}">Edit</button></h3>
      ${rows.map(([ico, l, v]) => `<div class="ci-row"><span class="ci-ico">${ico}</span><div class="grow"><div class="tiny muted">${l}</div><div class="small">${v}</div></div></div>`).join('')}
    </div>
    <div class="card"><h3>Links <button class="link" data-act="ci-edit" data-id="${s.id}">Edit</button></h3>
      ${[['🏫', 'Google Classroom', classroomLink(s)], ['💬', 'Group chat', i.chatLink], ['🔗', i.otherLabel || 'Other link', i.otherLink]].map(([ico, l, u]) => u
        ? `<a class="row-btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span class="ico">${ico}</span><span class="grow"><b>${esc(l)}</b><small class="ellip">${esc(u.replace(/^https?:\/\//, ''))}</small></span><span class="chev">↗</span></a>`
        : `<button class="row-btn" data-act="ci-edit" data-id="${s.id}"><span class="ico">${ico}</span><span class="grow"><b>${esc(l)}</b><small>Tap to add</small></span><span class="chev">+</span></button>`).join('')}
    </div>
    <div class="card"><div class="srow"><span class="grow small muted">Units</span><b class="small">${s.units ?? 3}</b></div>
      <div class="srow"><span class="grow small muted">Grade formula</span><b class="small">${esc(formulaLabel(s.id))}</b></div>
      <button class="btn link small" data-act="edit-subject" data-id="${s.id}">Edit subject name, code & color</button></div>`;
}

function viewClass() {
  const s = subj(UI.classId);
  if (!s) { UI.view = 'schedule'; UI.schedMode = 'classes'; return viewSchedule(); }
  const tab = UI.classTab;
  const seg = `<div class="seg">${[['stream', 'Stream'], ['work', 'Classwork'], ['grades', 'Grades'], ['info', 'Info']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="class-tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  return classBanner(s) + seg + (tab === 'work' ? classWork(s) : tab === 'grades' ? classGrades(s) : tab === 'info' ? classInfoTab(s) : classStream(s));
}

// ----- Networking tools (IT325): subnet calculator, practice quiz, flashcards -----
const ipToInt = s => {
  const p = String(s).trim().split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
  return p.reduce((a, x) => a * 256 + +x, 0);
};
const intToIp = n => [24, 16, 8, 0].map(b => (n >>> b) & 255).join('.');
const maskOf = p => (p === 0 ? 0 : (0xFFFFFFFF << (32 - p)) >>> 0);
function prefixOfMask(m) {
  const inv = (~m) >>> 0;
  if ((inv & (inv + 1)) !== 0) return null; // the host part must be all 1s, i.e. the mask's 1s are continuous
  let p = 0; for (let i = 31; i >= 0; i--) if ((m >>> i) & 1) p++;
  return p;
}
const ipClass = ip => { const a = ip >>> 24; return a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (multicast)' : 'E (reserved)'; };
const classfulPrefix = ip => { const a = ip >>> 24; return a < 128 ? 8 : a < 192 ? 16 : 24; };
function ipKind(ip) {
  const a = ip >>> 24, b = (ip >>> 16) & 255;
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'Private (RFC 1918)';
  if (a === 127) return 'Loopback';
  if (a === 169 && b === 254) return 'Link-local (APIPA)';
  if (a === 100 && b >= 64 && b <= 127) return 'Shared address space (CGNAT)';
  if (a === 0) return '"This network"';
  if (a >= 224 && a < 240) return 'Multicast';
  if (a >= 240) return 'Reserved';
  return 'Public';
}
function subnetInfo(ip, p) {
  const mask = maskOf(p), wild = (~mask) >>> 0;
  const net = (ip & mask) >>> 0, bc = (net | wild) >>> 0;
  const hosts = p === 32 ? 1 : p === 31 ? 2 : 2 ** (32 - p) - 2;
  const first = p >= 31 ? net : net + 1, last = p >= 31 ? bc : bc - 1;
  const idx = p === 0 ? 0 : Math.floor((p - 1) / 8); // octet holding the last network bit
  const blk = 256 - ((mask >>> (24 - 8 * idx)) & 255);
  return { ip, p, mask, wild, net, bc, hosts, first, last, idx, blk };
}
function parseSubnet(str) {
  const s = String(str || '').trim().replace(/\s+/g, ' ');
  if (!s) return { err: '' };
  let m, ip, p;
  if ((m = s.match(/^([\d.]+) ?\/ ?(\d{1,2})$/))) {
    ip = ipToInt(m[1]); p = +m[2];
    if (p > 32) return { err: 'The prefix must be /0 to /32.' };
  } else if ((m = s.match(/^([\d.]+)[ ,]+([\d.]+)$/))) {
    ip = ipToInt(m[1]);
    const mk = ipToInt(m[2]);
    if (mk == null) return { err: 'The mask isn’t a valid dotted address.' };
    p = prefixOfMask(mk);
    if (p == null) return { err: 'That mask isn’t valid: its 1 bits must be continuous (e.g. 255.255.255.192).' };
  } else if ((ip = ipToInt(s)) != null) {
    p = classfulPrefix(ip);
  } else return { err: 'Type an address like 192.168.10.77/26 or 192.168.10.77 255.255.255.192' };
  if (ip == null) return { err: 'Each part of the IP address must be 0–255.' };
  return subnetInfo(ip, p);
}
const ORD = ['1st', '2nd', '3rd', '4th'];
const octetOf = (n, i) => (n >>> (24 - 8 * i)) & 255;
function subnetSteps(r) {
  if (r.p === 0) return 'A /0 covers every IPv4 address.';
  if (r.p % 8 === 0) return `The mask ends exactly on an octet boundary, so the network keeps the first ${r.p / 8} octet${r.p > 8 ? 's' : ''} and sets the rest to 0; the broadcast sets the rest to 255.`;
  const o = octetOf(r.ip, r.idx), n = octetOf(r.net, r.idx);
  const starts = [];
  for (let x = 0; x < 256 && starts.length < 8; x += r.blk) starts.push(x);
  return `The interesting octet is the ${ORD[r.idx]} (mask ${octetOf(r.mask, r.idx)}). Block size = 256 − ${octetOf(r.mask, r.idx)} = <b>${r.blk}</b>, so subnets start at ${starts.join(', ')}${256 / r.blk > 8 ? ' and so on' : ''}. ` +
    `${o} falls in the block starting at <b>${n}</b>, so the network is ${intToIp(r.net)} and the broadcast is the next block minus 1: ${intToIp(r.bc)}.`;
}
function binIp(n, p) {
  let bits = '';
  for (let i = 31; i >= 0; i--) {
    const bit = (n >>> i) & 1, pos = 31 - i;
    bits += (pos === 0 ? '<b class="nb">' : pos === p ? '</b>' : '') + bit + (pos % 8 === 7 && pos < 31 ? '.' : '');
  }
  return bits + (p === 32 ? '</b>' : '');
}
function subnetOut(raw) {
  const r = parseSubnet(raw);
  if (r.err !== undefined) return r.err ? `<p class="small danger">${esc(r.err)}</p>` : '<p class="small muted">Type an address above.</p>';
  const row = (l, v, cls = '') => `<div class="sn-row"><span class="muted small">${l}</span><b class="mono ${cls}">${v}</b></div>`;
  return `<div class="sn-head"><b class="mono">${intToIp(r.net)}/${r.p}</b><span class="tiny muted">Class ${ipClass(r.ip)} · ${ipKind(r.ip)}</span></div>
    ${row('Network address', intToIp(r.net))}
    ${row('First usable host', intToIp(r.first))}
    ${row('Last usable host', intToIp(r.last))}
    ${row('Broadcast address', r.p >= 31 ? '—' : intToIp(r.bc))}
    ${row('Usable hosts', r.hosts.toLocaleString() + (r.p === 31 ? ' (point-to-point, RFC 3021)' : ''), 'ok')}
    ${row('Subnet mask', intToIp(r.mask))}
    ${row('Wildcard mask', intToIp(r.wild))}
    ${row('Prefix', '/' + r.p)}
    <div class="sn-bin"><div class="tiny muted">IP in binary (network bits highlighted)</div><code>${binIp(r.ip, r.p)}</code><div class="tiny muted" style="margin-top:4px">Mask</div><code>${binIp(r.mask, r.p)}</code></div>
    <p class="small muted sn-how">💡 ${subnetSteps(r)}</p>`;
}

// ---------- practice quiz ----------
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
function randomIpAndPrefix() {
  const k = rnd(0, 2);
  if (k === 0) return [ipToInt(`10.${rnd(0, 255)}.${rnd(0, 255)}.${rnd(1, 254)}`), rnd(12, 30)];
  if (k === 1) return [ipToInt(`172.${rnd(16, 31)}.${rnd(0, 255)}.${rnd(1, 254)}`), rnd(16, 30)];
  return [ipToInt(`192.168.${rnd(0, 255)}.${rnd(1, 254)}`), rnd(24, 30)];
}
const QUIZ_TYPES = ['net', 'net', 'bc', 'bc', 'first', 'last', 'hosts', 'mask', 'wild', 'fit'];
function makeQuestion() {
  const type = QUIZ_TYPES[rnd(0, QUIZ_TYPES.length - 1)];
  const [ip, p] = randomIpAndPrefix();
  const r = subnetInfo(ip, p), a = `${intToIp(ip)}/${p}`;
  switch (type) {
    case 'net': return { q: `What is the <b>network address</b> of <b class="mono">${a}</b>?`, ans: intToIp(r.net), kind: 'ip', why: subnetSteps(r) };
    case 'bc': return { q: `What is the <b>broadcast address</b> of <b class="mono">${a}</b>?`, ans: intToIp(r.bc), kind: 'ip', why: subnetSteps(r) };
    case 'first': return { q: `What is the <b>first usable host</b> in <b class="mono">${a}</b>?`, ans: intToIp(r.first), kind: 'ip', why: subnetSteps(r) + ` First usable = network + 1.` };
    case 'last': return { q: `What is the <b>last usable host</b> in <b class="mono">${a}</b>?`, ans: intToIp(r.last), kind: 'ip', why: subnetSteps(r) + ` Last usable = broadcast − 1.` };
    case 'hosts': return { q: `How many <b>usable hosts</b> fit in a <b class="mono">/${p}</b> subnet?`, ans: String(r.hosts), kind: 'num', why: `${32 - p} host bits → 2<sup>${32 - p}</sup> − 2 = ${r.hosts} (minus the network and broadcast addresses).` };
    case 'mask': return { q: `What is the <b>subnet mask</b> for <b class="mono">/${p}</b>?`, ans: intToIp(r.mask), kind: 'ip', why: `${p} ones then ${32 - p} zeros: ${binIp(r.mask, p)}` };
    case 'wild': return { q: `What is the <b>wildcard mask</b> for <b class="mono">/${p}</b>? (used in ACLs and OSPF)`, ans: intToIp(r.wild), kind: 'ip', why: `255.255.255.255 − ${intToIp(r.mask)} = ${intToIp(r.wild)}` };
    default: {
      const n = [2, 5, 10, 14, 25, 30, 50, 60, 100, 120, 200, 250, 500, 1000, 2000][rnd(0, 14)] + rnd(0, 3);
      const h = Math.ceil(Math.log2(n + 2));
      return { q: `What is the <b>smallest subnet</b> (prefix) that fits <b>${n} hosts</b>?`, ans: '/' + (32 - h), kind: 'prefix', why: `You need 2<sup>h</sup> − 2 ≥ ${n}. h = ${h} gives ${2 ** h - 2}${h > 2 ? ` (h = ${h - 1} gives only ${2 ** (h - 1) - 2})` : ''}, so ${h} host bits → /${32 - h}.` };
    }
  }
}
function quizCorrect(q, given) {
  const g = String(given || '').trim().replace(/\s+/g, '');
  if (q.kind === 'ip') return ipToInt(g) != null && ipToInt(g) === ipToInt(q.ans);
  if (q.kind === 'prefix') return g.replace(/^\//, '') === q.ans.slice(1);
  return g.replace(/,/g, '') === q.ans;
}
function quizBody() {
  const Z = S.quiz, q = UI.quiz || (UI.quiz = { ...makeQuestion(), given: null });
  const pct = Z.total ? Math.round((Z.right / Z.total) * 100) : null;
  return `<div class="stats">
      <div class="stat"><b class="count">${Z.right}/${Z.total}</b><span>correct</span></div>
      <div class="stat"><b class="count">${pct == null ? '—' : pct + '%'}</b><span>accuracy</span></div>
      <div class="stat"><b class="count">${Z.streak}</b><span>streak · best ${Z.best}</span></div>
    </div>
    <div class="card quiz">
      <div class="tiny muted">Subnetting practice</div>
      <p class="quiz-q">${q.q}</p>
      ${q.given == null ? `<form class="inline-form" data-form="quiz"><input name="a" class="mono" required autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="${q.kind === 'num' ? 'numeric' : 'decimal'}" placeholder="${q.kind === 'ip' ? 'e.g. 192.168.1.0' : q.kind === 'prefix' ? 'e.g. 26' : 'number'}" enterkeyhint="done"><button class="btn small primary" type="submit">Check</button></form>
        <button class="btn link small" data-act="quiz-skip">Skip / show answer</button>`
      : `<div class="quiz-res ${q.ok ? 'ok' : 'danger'}">${q.ok ? '✅ Correct!' : `❌ ${q.given ? `You wrote <b class="mono">${esc(q.given)}</b>. ` : ''}Answer: <b class="mono">${esc(q.ans)}</b>`}</div>
        <p class="small muted sn-how">💡 ${q.why}</p>
        <button class="btn primary" data-act="quiz-next">Next question →</button>`}
    </div>
    ${Z.total ? '<button class="btn link small" data-act="quiz-reset">Reset score</button>' : ''}`;
}

// ---------- flashcards ----------
// Built-in IT325 (CCNA ENSA) deck. Text in `backticks` shows as a command.
const FC_TOPICS = ['OSPF', 'Security', 'ACLs', 'NAT', 'WAN & VPN', 'QoS', 'Management', 'Design & Troubleshooting', 'Virtualization', 'Automation'];
const FC_BUILTIN = [
  ['o1', 'OSPF', 'What is the administrative distance of OSPF?', '110'],
  ['o2', 'OSPF', 'How is the OSPF cost of an interface calculated?', 'Cost = reference bandwidth ÷ interface bandwidth. The default reference is 100 Mbps, so FastEthernet and faster links all get cost 1 unless you change it with `auto-cost reference-bandwidth`.'],
  ['o3', 'OSPF', 'Which multicast addresses does OSPFv2 use?', '224.0.0.5 = all OSPF routers\n224.0.0.6 = all DR/BDR routers'],
  ['o4', 'OSPF', 'Name the five OSPF packet types.', 'Hello, Database Description (DBD), Link-State Request (LSR), Link-State Update (LSU), Link-State Acknowledgment (LSAck)'],
  ['o5', 'OSPF', 'List the OSPF neighbor states in order.', 'Down → Init → Two-Way → ExStart → Exchange → Loading → Full'],
  ['o6', 'OSPF', 'Default OSPF Hello and Dead intervals on Ethernet?', 'Hello 10 seconds, Dead 40 seconds (4 × Hello)'],
  ['o7', 'OSPF', 'How does a router choose its OSPF router ID?', '1. The `router-id` command\n2. Otherwise the highest IPv4 address on a loopback\n3. Otherwise the highest IPv4 address on an active physical interface'],
  ['o8', 'OSPF', 'How are the DR and BDR elected?', 'Highest interface priority wins (default 1; priority 0 can never be DR). A tie goes to the highest router ID. The election is not preemptive.'],
  ['o9', 'OSPF', 'Two ways to enable OSPFv2 on an interface?', '`network 10.1.1.0 0.0.0.255 area 0` in router ospf mode (wildcard match), or `ip ospf 10 area 0` directly on the interface'],
  ['o10', 'OSPF', 'What does `passive-interface` do in OSPF?', 'Stops sending Hellos out that interface so no neighbors form there, but its network is still advertised. Use it on LAN interfaces with no routers.'],
  ['o11', 'OSPF', 'How do you share a default route through OSPF?', 'Configure a default static route on the edge router, then `default-information originate` under router ospf.'],
  ['o12', 'OSPF', 'What must match for two routers to become OSPF neighbors?', 'Area ID, Hello and Dead intervals, subnet and mask, authentication, and area type. Router IDs must be unique. The MTU must match to reach Full.'],
  ['o13', 'OSPF', 'What changes with `ip ospf network point-to-point` on an Ethernet link?', 'No DR/BDR election happens, so adjacency forms faster. Good for router-to-router links.'],
  ['o14', 'OSPF', 'Commands to verify OSPF?', '`show ip ospf neighbor`, `show ip protocols`, `show ip ospf interface`, `show ip route ospf`'],

  ['s1', 'Security', 'What is the CIA triad?', 'Confidentiality, Integrity, Availability'],
  ['s2', 'Security', 'DoS vs DDoS?', 'DoS overwhelms or crashes a service from one source. DDoS does it from many compromised hosts at once (a botnet).'],
  ['s3', 'Security', 'Virus vs worm vs Trojan horse?', 'Virus: attaches to a program and needs user action to spread. Worm: replicates by itself across networks. Trojan: malware disguised as legitimate software.'],
  ['s4', 'Security', 'What is an on-path (man-in-the-middle) attack?', 'An attacker secretly intercepts or alters traffic between two parties, for example by ARP spoofing.'],
  ['s5', 'Security', 'What does AAA stand for?', 'Authentication (who are you), Authorization (what can you do), Accounting (what did you do)'],
  ['s6', 'Security', 'Symmetric vs asymmetric encryption?', 'Symmetric: one shared key, fast (AES). Asymmetric: public/private key pair, slower (RSA), used for key exchange and digital signatures.'],
  ['s7', 'Security', 'What do hash functions like SHA-256 provide? What does HMAC add?', 'Hashes provide integrity (any change gives a different hash). HMAC adds a secret key, so it also proves who sent it (authenticity).'],
  ['s8', 'Security', 'Name common reconnaissance and access attacks.', 'Reconnaissance: ping sweeps, port scans, information queries. Access: password attacks, spoofing, trust exploitation, port redirection, buffer overflow, man-in-the-middle.'],

  ['a1', 'ACLs', 'Standard vs extended IPv4 ACL?', 'Standard filters by source IP only (numbers 1–99, 1300–1999). Extended filters by source, destination, protocol and port (100–199, 2000–2699).'],
  ['a2', 'ACLs', 'Where should standard and extended ACLs be placed?', 'Extended: as close to the source as possible. Standard: as close to the destination as possible.'],
  ['a3', 'ACLs', 'What is at the end of every ACL?', 'An implicit `deny any`. Traffic not permitted by any line is dropped, so every ACL needs at least one permit.'],
  ['a4', 'ACLs', 'How is an ACL processed?', 'Top to bottom. The first matching line is applied and the rest are skipped, so put specific lines before general ones.'],
  ['a5', 'ACLs', 'How many ACLs can be applied to one interface?', 'One per protocol, per direction: for example one IPv4 ACL inbound and one IPv4 ACL outbound.'],
  ['a6', 'ACLs', 'Wildcard mask for a single host and for any address?', 'Host: 0.0.0.0 (or the `host` keyword). Any: 255.255.255.255 (or the `any` keyword).'],
  ['a7', 'ACLs', 'Command to apply ACL 101 to traffic coming into an interface?', '`ip access-group 101 in` (interface config)'],
  ['a8', 'ACLs', 'How do you restrict which hosts can SSH/Telnet into a router?', 'Create a standard ACL, then `access-class <acl> in` under `line vty 0 15`.'],
  ['a9', 'ACLs', 'Write an extended ACE that lets 192.168.10.0/24 browse HTTPS anywhere.', '`access-list 110 permit tcp 192.168.10.0 0.0.0.255 any eq 443`'],
  ['a10', 'ACLs', 'Commands to check ACLs?', '`show access-lists` (shows match counters) and `show ip interface` (shows which ACL is applied where)'],

  ['n1', 'NAT', 'Private IPv4 address ranges (RFC 1918)?', '10.0.0.0/8\n172.16.0.0/12 (172.16.0.0 – 172.31.255.255)\n192.168.0.0/16'],
  ['n2', 'NAT', 'Inside local vs inside global address?', 'Inside local: the private address of an inside host. Inside global: the public address that represents it on the outside.'],
  ['n3', 'NAT', 'Static NAT vs dynamic NAT vs PAT?', 'Static: fixed one-to-one mapping (for servers). Dynamic: one-to-one from a pool of public addresses, first come first served. PAT (NAT overload): many hosts share one public address, told apart by port numbers.'],
  ['n4', 'NAT', 'Configure PAT using the outside interface address.', '`access-list 1 permit 192.168.1.0 0.0.0.255`\n`ip nat inside source list 1 interface g0/1 overload`\nplus `ip nat inside` / `ip nat outside` on the interfaces'],
  ['n5', 'NAT', 'Configure static NAT for a web server.', '`ip nat inside source static 192.168.1.10 209.165.200.5` and mark the inside and outside interfaces'],
  ['n6', 'NAT', 'Commands to verify NAT?', '`show ip nat translations`, `show ip nat statistics`; clear with `clear ip nat translation *`'],

  ['w1', 'WAN & VPN', 'Site-to-site VPN vs remote-access VPN?', 'Site-to-site joins whole networks through VPN gateways; users don’t notice it. Remote-access lets one user connect, with a VPN client or clientless through a browser (SSL/TLS).'],
  ['w2', 'WAN & VPN', 'What security services does IPsec provide?', 'Confidentiality (encryption), integrity (hashing), origin authentication, and anti-replay protection. Diffie-Hellman handles secure key exchange.'],
  ['w3', 'WAN & VPN', 'What is GRE and why combine it with IPsec?', 'GRE is a simple tunnel that can carry multicast and routing protocol traffic but has no encryption. GRE over IPsec gets both.'],
  ['w4', 'WAN & VPN', 'What does Diffie-Hellman do?', 'Lets two peers agree on a shared secret key over an untrusted network without ever sending the key.'],
  ['w5', 'WAN & VPN', 'Name four WAN topologies.', 'Point-to-point, hub-and-spoke, full mesh, dual-homed'],
  ['w6', 'WAN & VPN', 'Name common modern WAN and internet connections.', 'Dedicated: leased lines. Ethernet WAN / Metro Ethernet, MPLS. Internet-based: DSL, cable, fiber (FTTH), wireless/cellular (4G/5G), satellite.'],

  ['q1', 'QoS', 'What are the three main problems QoS manages?', 'Delay (latency), jitter (variation in delay) and packet loss, plus bandwidth allocation'],
  ['q2', 'QoS', 'Voice traffic targets?', 'One-way latency ≤ 150 ms, jitter ≤ 30 ms, packet loss ≤ 1%'],
  ['q3', 'QoS', 'Name the three QoS models.', 'Best effort (no QoS), IntServ (reserves resources end to end with RSVP), DiffServ (classifies and marks traffic, handled hop by hop; most scalable).'],
  ['q4', 'QoS', 'Which DSCP marking is used for voice?', 'EF (Expedited Forwarding), decimal 46'],
  ['q5', 'QoS', 'Which queuing gives voice a strict priority queue?', 'LLQ (Low Latency Queuing): CBWFQ plus a strict priority queue'],
  ['q6', 'QoS', 'What are traffic policing and shaping?', 'Policing drops or re-marks traffic over the rate. Shaping buffers excess traffic and sends it later, smoothing bursts.'],

  ['m1', 'Management', 'CDP vs LLDP?', 'Both discover directly connected neighbors. CDP is Cisco-proprietary; LLDP is the vendor-neutral standard (IEEE 802.1AB). Enable LLDP with `lldp run`.'],
  ['m2', 'Management', 'What is NTP and what is a stratum?', 'NTP synchronizes device clocks, which matters for logs and certificates. Stratum is the number of hops from an authoritative clock: stratum 1 servers connect directly to it.'],
  ['m3', 'Management', 'List the syslog severity levels.', '0 Emergency, 1 Alert, 2 Critical, 3 Error, 4 Warning, 5 Notification, 6 Informational, 7 Debugging'],
  ['m4', 'Management', 'What are the parts of SNMP and its ports?', 'Manager, agents and the MIB. UDP 161 for polling, UDP 162 for traps. SNMPv3 adds authentication and encryption.'],
  ['m5', 'Management', 'How do you back up a config to a TFTP server?', '`copy running-config tftp:`. Restore with `copy tftp: running-config`.'],
  ['m6', 'Management', 'How do you recover a lost router password?', 'Interrupt boot into ROMMON, set `confreg 0x2142` to skip the startup config, reboot, copy startup to running, set a new password, restore `config-register 0x2102`, save.'],

  ['d1', 'Design & Troubleshooting', 'Three layers of the hierarchical network design?', 'Access (connects end devices), distribution (policy, routing between VLANs), core (fast backbone). A collapsed core merges core and distribution.'],
  ['d2', 'Design & Troubleshooting', 'Name structured troubleshooting methods.', 'Top-down, bottom-up, divide-and-conquer, follow-the-path, substitution, comparison, educated guess'],
  ['d3', 'Design & Troubleshooting', 'Seven steps of the general troubleshooting process?', '1 Define the problem · 2 Gather information · 3 Analyze information · 4 Eliminate possible causes · 5 Propose a hypothesis · 6 Test the hypothesis · 7 Solve and document'],
  ['d4', 'Design & Troubleshooting', 'What is a network baseline and why record it?', 'A record of normal performance (CPU, bandwidth, errors) over time. It shows what “abnormal” looks like when troubleshooting.'],

  ['v1', 'Virtualization', 'Type 1 vs Type 2 hypervisor?', 'Type 1 runs directly on hardware (bare metal, e.g. VMware ESXi). Type 2 runs on top of a host OS (e.g. VirtualBox).'],
  ['v2', 'Virtualization', 'What does SDN separate?', 'The control plane (routing decisions) from the data plane (forwarding). A central controller makes decisions; northbound APIs talk to apps, southbound APIs (e.g. OpenFlow) talk to devices.'],
  ['v3', 'Virtualization', 'Name the three cloud service models.', 'SaaS (software, e.g. Gmail), PaaS (platform for developers), IaaS (virtual servers and networks)'],

  ['u1', 'Automation', 'Which data formats are used in network automation?', 'JSON, XML and YAML'],
  ['u2', 'Automation', 'Write a small JSON object for a router.', '{"hostname": "R1", "interfaces": ["g0/0", "g0/1"]}\nObjects use { } with "key": value pairs; arrays use [ ].'],
  ['u3', 'Automation', 'Which HTTP methods does a REST API use?', 'GET (read), POST (create), PUT/PATCH (update), DELETE (remove). REST is stateless and usually exchanges JSON.'],
  ['u4', 'Automation', 'What do HTTP status codes 200, 201, 401, 404 and 500 mean?', '200 OK · 201 Created · 401 Unauthorized · 404 Not Found · 500 Internal Server Error'],
  ['u5', 'Automation', 'Ansible vs Puppet/Chef?', 'Ansible is agentless, pushes over SSH and uses YAML playbooks. Puppet and Chef install an agent on devices (Puppet uses its own language, Chef uses Ruby).'],
  ['u6', 'Automation', 'What is intent-based networking (IBN)?', 'You state the desired outcome (“intent”); the system turns it into configs and keeps checking the network matches. Cisco DNA Center is an example controller.'],
];
const FC_DAYS = [0, 1, 3, 7, 14, 30]; // days until the next review, by box 1–5
const fcCards = () => [...FC_BUILTIN.map(([id, topic, q, a]) => ({ id, topic, q, a, builtin: true })), ...S.fc.mine];
const fcProg = id => S.fc.prog[id];
const fcIsDue = (c, now = Date.now()) => { const p = fcProg(c.id); return p && p.due <= now; };
const fcText = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>');
const fcTopics = () => [...new Set([...FC_TOPICS, ...S.fc.mine.map(c => c.topic)])];
function fcStart(practice) {
  const t = UI.fcTopic, now = Date.now();
  const pool = fcCards().filter(c => !t || c.topic === t);
  let queue;
  if (practice) queue = shuffle(pool).slice(0, 15).map(c => c.id);
  else {
    const due = shuffle(pool.filter(c => fcIsDue(c, now)));
    const fresh = pool.filter(c => !fcProg(c.id)).slice(0, 10);
    queue = [...due, ...fresh].slice(0, 25).map(c => c.id);
  }
  UI.fc = { queue, i: 0, flipped: false, knew: 0, missed: 0, retried: {} };
}
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fcGrade(knew) {
  const F = UI.fc, id = F.queue[F.i], p = S.fc.prog[id] || { box: 0, due: 0 };
  if (knew) {
    p.box = F.retried[id] ? 1 : Math.min(5, p.box + 1); // missed earlier this round → back tomorrow
    const d = startOfDay(new Date()); d.setDate(d.getDate() + FC_DAYS[p.box]);
    p.due = d.getTime(); F.knew++;
  } else {
    p.box = 1; p.due = Date.now(); F.missed++;
    if ((F.retried[id] || 0) < 2) { F.queue.push(id); F.retried[id] = (F.retried[id] || 0) + 1; } // see it again this round
  }
  S.fc.prog[id] = p;
  F.i++; F.flipped = false;
  save();
}
function flashBody() {
  const F = UI.fc, cards = fcCards(), byId = Object.fromEntries(cards.map(c => [c.id, c]));
  if (F && F.i < F.queue.length) {
    const c = byId[F.queue[F.i]];
    if (!c) { F.i++; return flashBody(); }
    return `<div class="fc-top"><span class="small muted">Card ${F.i + 1} of ${F.queue.length}</span><button class="link small" data-act="fc-stop">End</button></div>
      <div class="bar" style="margin-bottom:12px"><i style="width:${(F.i / F.queue.length) * 100}%"></i></div>
      <div class="card fc-card ${F.flipped ? 'flipped' : ''}" ${F.flipped ? '' : 'data-act="fc-flip"'}>
        <span class="tag">${esc(c.topic)}</span>
        <p class="fc-q">${fcText(c.q)}</p>
        ${F.flipped ? `<div class="fc-a">${fcText(c.a)}</div>` : '<p class="tiny muted fc-tap">Think of the answer, then tap to reveal</p>'}
      </div>
      ${F.flipped ? `<div class="two fc-btns"><button class="btn" data-act="fc-grade" data-v="0">😕 Didn’t know</button><button class="btn primary" data-act="fc-grade" data-v="1">✅ Knew it</button></div>`
        : '<button class="btn primary" data-act="fc-flip">Show answer</button>'}`;
  }
  let html = '';
  if (F && F.queue.length) {
    const total = F.knew + F.missed;
    html += `<div class="card fc-done"><div class="big">${F.missed ? '👍' : '🎉'}</div><b>Round done</b><p class="small muted">You knew ${F.knew} of ${total} answers${F.missed ? '. Cards you missed come back sooner.' : '. Perfect!'}</p></div>`;
  }
  const t = UI.fcTopic, now = Date.now();
  const pool = cards.filter(c => !t || c.topic === t);
  const due = pool.filter(c => fcIsDue(c, now)).length, fresh = pool.filter(c => !fcProg(c.id)).length;
  const mastered = pool.filter(c => (fcProg(c.id)?.box || 0) >= 4).length;
  const nextDue = pool.map(c => fcProg(c.id)?.due).filter(d => d && d > now).sort((a, b) => a - b)[0];
  html += `<div class="hchips"><button class="chip ${!t ? 'on' : ''}" data-act="fc-topic" data-v="">All</button>${fcTopics().map(x => `<button class="chip ${t === x ? 'on' : ''}" data-act="fc-topic" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="stats">
      <div class="stat"><b class="count ${due ? 'warn' : ''}">${due}</b><span>due now</span></div>
      <div class="stat"><b class="count">${fresh}</b><span>new</span></div>
      <div class="stat"><b class="count ok">${mastered}/${pool.length}</b><span>mastered</span></div>
    </div>`;
  html += due || fresh ? `<button class="btn primary" data-act="fc-start">Start review · ${Math.min(25, due + Math.min(10, fresh))} cards</button>`
    : `<div class="card"><p class="small">✅ All caught up${nextDue ? `. Next review ${(n => n <= 1 ? 'tomorrow' : 'on ' + fmtLong(new Date(nextDue)))(dayDiff(new Date(nextDue), new Date()))}` : ''}.</p></div><button class="btn" data-act="fc-practice">Practice anyway (doesn’t wait for due dates)</button>`;
  html += `<div class="card" style="margin-top:12px"><h3>By topic</h3>${fcTopics().map(x => {
      const ps = cards.filter(c => c.topic === x); if (!ps.length) return '';
      const m = ps.filter(c => (fcProg(c.id)?.box || 0) >= 4).length, seen = ps.filter(c => fcProg(c.id)).length;
      return `<div class="fc-topic" data-act="fc-topic" data-v="${esc(x)}"><div class="row"><span class="small grow">${esc(x)}</span><span class="tiny muted">${m}/${ps.length} mastered</span></div><div class="bar"><i style="width:${(m / ps.length) * 100}%"></i><i class="seen" style="width:${((seen - m) / ps.length) * 100}%"></i></div></div>`;
    }).join('')}</div>
    <div class="card"><h3>My cards <button class="link" data-act="fc-add">+ Add</button></h3>
      ${S.fc.mine.length ? S.fc.mine.map(c => `<div class="fc-mine" data-act="fc-edit" data-id="${c.id}"><span class="tag">${esc(c.topic)}</span><span class="small ellip grow">${esc(c.q)}</span><span class="chev">›</span></div>`).join('')
        : '<p class="small muted">Add your own cards from lectures and labs. They join the reviews.</p>'}
    </div>
    <p class="tiny muted" style="text-align:center">Cards you know come back after 1, 3, 7, 14, then 30 days. Missed cards come back right away.${Object.keys(S.fc.prog).length ? ' <button class="link tiny" data-act="fc-reset">Reset progress</button>' : ''}</p>`;
  return html;
}
function fcForm(c) {
  const isNew = !c;
  const v = c || { topic: UI.fcTopic || 'OSPF', q: '', a: '' };
  openSheet(isNew ? 'New flashcard' : 'Edit flashcard', `
    <label class="field"><span>Topic</span><input name="topic" list="fc-topics" required maxlength="40" value="${esc(v.topic)}"><datalist id="fc-topics">${fcTopics().map(t => `<option value="${esc(t)}">`).join('')}</datalist></label>
    <label class="field"><span>Question</span><textarea name="q" rows="2" required maxlength="300">${esc(v.q)}</textarea></label>
    <label class="field"><span>Answer</span><textarea name="a" rows="4" required maxlength="1000" placeholder="Tip: wrap commands in \`backticks\`">${esc(v.a)}</textarea></label>
    <div class="actions"><button class="btn primary" type="submit">${isNew ? 'Add card' : 'Save'}</button>
    ${isNew ? '' : `<button type="button" class="btn danger-text" data-act="fc-del" data-id="${c.id}">Delete card</button>`}</div>`, {
    onSubmit: d => {
      const clean = { topic: d.topic.trim() || 'Other', q: d.q.trim(), a: d.a.trim() };
      if (!clean.q || !clean.a) { toast('Fill in the question and answer'); return false; }
      if (isNew) S.fc.mine.push({ id: 'my' + uid(), ...clean }); else Object.assign(c, clean);
      save(); render(); toast(isNew ? 'Card added' : 'Card saved');
    },
  });
}

function viewTools() {
  const tab = UI.toolTab;
  const seg = `<div class="seg">${[['subnet', 'Subnet calc'], ['quiz', 'Practice'], ['cards', 'Flashcards']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="tool-tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (tab === 'quiz') return seg + quizBody();
  if (tab === 'cards') return seg + flashBody();
  return seg + `<div class="card">
      <label class="field" style="margin:0"><span>IP address with prefix or mask</span>
        <input class="mono" data-input="subnet" value="${esc(UI.snInput)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="decimal" placeholder="192.168.10.77/26"></label>
      <div class="hchips" style="margin:10px -16px 0">${[8, 16, 20, 22, 23, 24, 25, 26, 27, 28, 29, 30].map(p => `<button class="chip sm" data-act="sn-prefix" data-v="${p}">/${p}</button>`).join('')}</div>
    </div>
    <div class="card" id="sn-out">${subnetOut(UI.snInput)}</div>`;
}

// ----- Study resources -----
// Free and legal only. Every link was checked when it was added (December 2026).
const RES_ICONS = { book: '📗', course: '🎓', site: '🌐', video: '🎥', tool: '🛠️', link: '🔗' };
const RESOURCES = {
  s322: [
    ['book', 'Eloquent JavaScript', 'Full book by Marijn Haverbeke, free online', 'https://eloquentjavascript.net/'],
    ['book', 'Automate the Boring Stuff with Python', 'Full book by Al Sweigart. Scripting by example', 'https://automatetheboringstuff.com/'],
    ['book', 'Think Python', 'Full book by Allen Downey, free online', 'https://allendowney.github.io/ThinkPython/'],
    ['course', 'Full Stack Open', 'University of Helsinki: REST APIs, Node.js, JSON, databases', 'https://fullstackopen.com/en/'],
    ['course', 'Back End Development and APIs', 'freeCodeCamp course with a free certificate', 'https://www.freecodecamp.org/learn/back-end-development-and-apis/'],
    ['site', 'MDN: HTTP', 'How web requests and responses work', 'https://developer.mozilla.org/en-US/docs/Web/HTTP'],
    ['site', 'MDN: Using Fetch', 'Calling APIs and handling JSON in JavaScript', 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch'],
    ['site', 'OWASP Top 10', 'The most important web security risks', 'https://owasp.org/www-project-top-ten/'],
  ],
  s323: [
    ['course', 'Android Basics with Compose', "Google's free Android course (Kotlin)", 'https://developer.android.com/courses/android-basics-compose/course'],
    ['course', 'Flutter documentation', 'Official guides and codelabs', 'https://docs.flutter.dev/'],
    ['course', 'CS50 Web Programming', 'Harvard, free: Python, JavaScript, Django', 'https://cs50.harvard.edu/web/'],
    ['course', 'Machine Learning Crash Course', 'Google, free', 'https://developers.google.com/machine-learning/crash-course'],
    ['course', 'Elements of AI', 'University of Helsinki, beginner-friendly', 'https://www.elementsofai.com/'],
    ['course', 'Hugging Face courses', 'AI, LLMs and agents, free', 'https://huggingface.co/learn'],
  ],
  s321: [
    ['book', 'Social Science Research (Bhattacherjee)', 'Free open textbook on research methods', 'https://digitalcommons.usf.edu/oa_textbooks/3/'],
    ['book', 'SWEBOK Guide', 'IEEE guide to software engineering', 'https://www.computer.org/education/bodies-of-knowledge/software-engineering'],
    ['site', 'ISO/IEC 25010 quality model', 'Common basis for evaluating capstone systems', 'https://iso25000.com/index.php/en/iso-25000-standards/iso-25010'],
    ['site', 'Purdue OWL: APA style', 'Formatting and citation guide', 'https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/general_format.html'],
    ['tool', 'Zotero', 'Free reference manager that formats citations for you', 'https://www.zotero.org/'],
    ['site', 'The Scrum Guide', 'If your team works in sprints', 'https://scrumguides.org/'],
  ],
  s325: [
    ['course', 'Cisco Networking Academy', 'The official ENSA course (through your class)', 'https://www.netacad.com/'],
    ['tool', 'Cisco Packet Tracer', 'Free network simulator with a NetAcad account', 'https://www.netacad.com/cisco-packet-tracer'],
    ['video', "Jeremy's IT Lab (YouTube)", 'Free full CCNA video course', 'https://www.youtube.com/@JeremysITLab'],
    ['site', "Jeremy's IT Lab: CCNA resources", 'Free Packet Tracer labs and flashcards', 'https://www.jeremysitlab.com/ccna-resources/'],
    ['site', 'Practical Networking', 'Clear explanations of subnetting and routing', 'https://www.practicalnetworking.net/'],
    ['course', 'Cisco DevNet Learning Labs', 'Network automation: REST APIs, JSON/YAML, Ansible', 'https://developer.cisco.com/learning/'],
  ],
};
function resRow(icon, title, desc, url, del) {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { }
  return `<div class="res"><a class="res-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
      <span class="ico">${icon}</span><span class="grow"><b>${esc(title)}</b><small>${esc(desc || host)}</small></span><span class="ext">↗</span></a>
      ${del ? `<button type="button" class="x" data-act="res-del" data-id="${del}" aria-label="Remove link">✕</button>` : ''}</div>`;
}
function viewResources() {
  const sf = UI.resSubject;
  const chips = `<div class="hchips"><button class="chip ${!sf ? 'on' : ''}" data-act="res-subj" data-v="">All</button>${S.subjects.map(s => `<button class="chip ${sf === s.id ? 'on' : ''}" style="--c:${s.color}" data-act="res-subj" data-v="${s.id}">${esc(s.code)}</button>`).join('')}</div>`;
  const cards = S.subjects.filter(s => !sf || s.id === sf).map(s => {
    const built = (RESOURCES[s.id] || []).map(([k, t, d, u]) => resRow(RES_ICONS[k], t, d, u));
    const mine = (S.links || []).filter(l => l.subjectId === s.id).map(l => resRow(RES_ICONS.link, l.title, l.note, l.url, l.id));
    return `<div class="card" style="--c:${s.color}">
      <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow small muted ellip">${esc(s.name)}</span></div>
      ${built.join('') + mine.join('') || '<p class="small muted" style="margin-top:8px">No links yet.</p>'}
      <button type="button" class="btn small" data-act="res-add" data-id="${s.id}" style="margin-top:10px">+ Add your own link</button>
    </div>`;
  }).join('');
  return chips + `<p class="hint intro">Everything here is free and legal. Links open in Safari and need internet. Avoid sites offering “free PDFs” of paid books: they're pirated and often carry malware.</p>` + cards;
}
function linkForm(sid) {
  openSheet('Add a link', `
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(sid)}</select></label>
    <label class="field"><span>Title</span><input name="title" required maxlength="80" placeholder="e.g. Teacher's slides"></label>
    <label class="field"><span>Link</span><input name="url" required inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://…"></label>
    <label class="field"><span>Note (optional)</span><input name="note" maxlength="100" placeholder="What it's for"></label>
    <div class="actions"><button class="btn primary" type="submit">Save link</button></div>`, {
    onSubmit: d => {
      let url = d.url.trim();
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      try { const u = new URL(url); if (!u.hostname.includes('.')) throw 0; } catch { toast('That link doesn’t look right'); return false; }
      S.links = S.links || [];
      S.links.push({ id: uid(), subjectId: d.subjectId, title: d.title.trim() || url, url, note: d.note.trim() });
      save(); render(); toast('Link saved');
    },
  });
}

// ----- Notes -----
function viewNotes() {
  const sf = UI.notesSubject;
  const chips = `<div class="hchips"><button class="chip ${!sf ? 'on' : ''}" data-act="note-subj" data-v="">All</button>${S.subjects.map(s => `<button class="chip ${sf === s.id ? 'on' : ''}" style="--c:${s.color}" data-act="note-subj" data-v="${s.id}">${esc(s.code)}</button>`).join('')}</div>`;
  const list = S.notes.filter(n => !sf || n.subjectId === sf).sort((a, b) => b.updatedAt - a.updatedAt);
  if (!list.length) return chips + emptyState('📝', 'No notes yet', 'Tap + to write a note or snap a photo of the whiteboard.');
  return chips + list.map(n => `<div class="card" style="--c:${colorOf(n.subjectId)}" data-act="edit-note" data-id="${n.id}">
    <div class="row"><span class="tag">${esc(codeOf(n.subjectId))}</span><b class="grow ellip">${esc(n.title || 'Untitled')}</b></div>
    ${n.body ? `<div class="note-snip">${esc(n.body)}</div>` : ''}
    <div class="tiny muted" style="margin-top:6px">${fmtDate(new Date(n.updatedAt))}${n.photos?.length ? ` · 📷 ${n.photos.length}` : ''}</div>
  </div>`).join('');
}

function compressImage(file, max = 1280, q = 0.72) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read image')); };
    img.src = url;
  });
}

function noteForm(n) {
  const isNew = !n;
  const v = n || { subjectId: UI.notesSubject || S.subjects[0]?.id, title: '', body: '', photos: [] };
  const photos = [...(v.photos || [])];
  openSheet(isNew ? 'New note' : 'Edit note', `
    <label class="field"><span>Subject</span><select name="subjectId">${subjectOptions(v.subjectId)}</select></label>
    <label class="field"><span>Title</span><input name="title" maxlength="120" value="${esc(v.title)}" placeholder="e.g. Week 5 – REST APIs"></label>
    <label class="field"><span>Note</span><textarea name="body" rows="8" placeholder="Write your notes here…">${esc(v.body)}</textarea></label>
    <div class="field"><span>Photos</span><div class="thumbs" id="thumbs"></div>
      <button type="button" class="btn small" id="add-photo">📷 Add photo</button>
      <input type="file" id="photo-input" accept="image/*" multiple hidden>
    </div>
    <div class="actions">
      <button class="btn primary" type="submit">${isNew ? 'Save note' : 'Save changes'}</button>
      ${isNew ? '' : `<button type="button" class="btn danger-text" data-act="del-note" data-id="${n.id}">Delete note</button>`}
    </div>`, {
    onMount: f => {
      const paint = () => { $('#thumbs', f).innerHTML = photos.map((p, i) => `<div class="th"><img src="${p}" alt="Photo ${i + 1}" data-i="${i}"><button type="button" class="rm" data-rmi="${i}" aria-label="Remove photo">✕</button></div>`).join(''); };
      paint();
      $('#add-photo', f).onclick = () => $('#photo-input', f).click();
      $('#photo-input', f).onchange = async e => {
        const files = [...e.target.files];
        if (!files.length) return;
        toast(`Adding ${plural(files.length, 'photo')}…`);
        for (const file of files) {
          try { photos.push(await compressImage(file)); } catch { toast('Could not read one of the photos'); }
        }
        e.target.value = '';
        paint();
      };
      $('#thumbs', f).addEventListener('click', e => {
        const rm = e.target.closest('[data-rmi]');
        if (rm) { if (confirm('Remove this photo?')) { photos.splice(+rm.dataset.rmi, 1); paint(); } return; }
        const img = e.target.closest('img[data-i]');
        if (img) showPhoto(photos[+img.dataset.i]);
      });
    },
    onSubmit: d => {
      const data = { subjectId: d.subjectId, title: d.title.trim(), body: d.body, photos, updatedAt: Date.now() };
      if (!data.title && !data.body.trim() && !photos.length) { toast('Note is empty'); return false; }
      if (isNew) S.notes.push({ id: uid(), ...data });
      else Object.assign(n, data);
      save(); render(); toast('Note saved');
    },
  });
}

// ----- Focus timer -----
const timerDur = mode => (mode === 'break' ? S.settings.breakMin : S.settings.focusMin) * 60000;
function ensureTimer() {
  if (!S.timer) S.timer = { mode: 'focus', subjectId: S.subjects[0]?.id || '', running: false, left: timerDur('focus'), dur: timerDur('focus'), endAt: 0 };
  return S.timer;
}
const timerLeft = () => { const T = ensureTimer(); return T.running ? Math.max(0, T.endAt - Date.now()) : T.left; };
const R = 108, CIRC = 2 * Math.PI * R;

function viewFocus() {
  const T = ensureTimer();
  const todayMin = S.sessions.filter(s => dayKey(new Date(s.at)) === dayKey(new Date())).reduce((a, s) => a + s.minutes, 0);
  const todayCount = S.sessions.filter(s => dayKey(new Date(s.at)) === dayKey(new Date())).length;
  const color = T.mode === 'break' ? '#059669' : colorOf(T.subjectId);
  const elapsed = T.dur - timerLeft();
  return `<div class="seg">${[['focus', `Focus ${S.settings.focusMin}m`], ['break', `Break ${S.settings.breakMin}m`]].map(([k, l]) => `<button class="${T.mode === k ? 'on' : ''}" data-act="timer-mode" data-v="${k}">${l}</button>`).join('')}</div>
    <label class="field"><span>Studying</span><select data-change="timer-subj" ${T.running ? 'disabled' : ''}>${subjectOptions(T.subjectId)}</select></label>
    <div class="timer ${T.running ? 'running' : ''}" style="--c:${color}">
      <svg viewBox="0 0 240 240"><circle class="track" cx="120" cy="120" r="${R}"/><circle id="tm-ring" class="prog" cx="120" cy="120" r="${R}" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC * (1 - timerLeft() / T.dur)}"/></svg>
      <div class="t"><b id="tm-time">${fmtTimer(timerLeft())}</b><span>${T.mode === 'break' ? 'Break' : T.running ? 'Focusing' : elapsed > 1000 ? 'Paused' : 'Ready'}</span></div>
    </div>
    <div class="btn-row">
      ${T.running ? `<button class="btn primary" data-act="timer-pause">Pause</button>` : `<button class="btn primary" data-act="timer-start">${elapsed > 1000 ? 'Resume' : 'Start'}</button>`}
      <button class="btn" data-act="timer-reset">Reset</button>
    </div>
    ${T.mode === 'focus' && elapsed >= 60000 ? `<button class="btn link" style="width:100%;margin-top:6px" data-act="timer-log">Stop & log ${Math.floor(elapsed / 60000)} min</button>` : ''}
    <div class="stats" style="margin-top:16px;grid-template-columns:1fr 1fr">
      <div class="stat"><b>${fmtMin(todayMin)}</b><span>focused today</span></div>
      <div class="stat"><b>${todayCount}</b><span>${todayCount === 1 ? 'session' : 'sessions'} today</span></div>
    </div>
    <p class="hint" style="text-align:center">Keep SemTrack open while the timer runs. iPhone pauses web apps in the background, but the time is tracked correctly when you come back.</p>`;
}
const fmtTimer = ms => { const s = Math.ceil(ms / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
function paintTimer() {
  const T = S.timer;
  const el = $('#tm-time'), ring = $('#tm-ring');
  if (!el || !T) return;
  const left = timerLeft();
  el.textContent = fmtTimer(left);
  ring.setAttribute('stroke-dashoffset', CIRC * (1 - left / T.dur));
  document.title = T.running ? `${fmtTimer(left)} · SemTrack` : 'SemTrack';
}
function timerComplete() {
  const T = S.timer;
  if (T.mode === 'focus') {
    const minutes = Math.round(T.dur / 60000);
    S.sessions.push({ id: uid(), subjectId: T.subjectId, minutes, at: Date.now() });
    confetti();
    notify('Focus session done! 🎉', `${minutes} min of ${codeOf(T.subjectId)}. Time for a ${S.settings.breakMin}-minute break.`).then(ok => { if (!ok) toast(`🎉 ${minutes} min logged. Take a break!`); });
    T.mode = 'break';
  } else {
    notify('Break is over', 'Ready for another focus session?').then(ok => { if (!ok) toast('Break over. Ready to focus?'); });
    T.mode = 'focus';
  }
  T.running = false; T.dur = T.left = timerDur(T.mode);
  document.title = 'SemTrack';
  save();
  if (UI.view === 'focus' && !sheetOpen()) render();
}
function tick() {
  const T = S?.timer;
  if (!T || !T.running) return;
  if (Date.now() >= T.endAt) timerComplete();
  else if (UI.view === 'focus') paintTimer();
}

// ----- Settings -----
function notifStatus() {
  if (!('Notification' in window)) return 'Not available here. On iPhone, notifications only work when SemTrack is opened from the Home Screen (iOS 16.4 or newer).';
  if (Notification.permission === 'granted') return 'On. You get deadline alerts while SemTrack is open or was used recently. For alarms that always ring, use "Add to iPhone Calendar" on a task.';
  if (Notification.permission === 'denied') return 'Blocked. Turn them on in iPhone Settings → Notifications → SemTrack.';
  return 'Off. Turn on to get alerts for upcoming deadlines and when a focus session ends.';
}

function viewSettings() {
  const st = S.settings;
  const sel = (name, pairs, cur) => `<select name="${name}">${pairs.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<form class="card" data-form="settings">
      <h3>Appearance</h3>
      <label class="field"><span>Theme</span>${sel('theme', [['auto', 'Match iPhone'], ['light', 'Light'], ['dark', 'Dark']], st.theme)}</label>
      <h3 class="mt">Grading</h3>
      <label class="field"><span>Show grades as</span>${sel('scale', [['ph', '1.00 – 5.00 scale (1.00 highest)'], ['both', 'Both (e.g. 88.5% · 1.75)'], ['pct', 'Percentage (e.g. 88.5%)']], st.scale)}</label>
      <label class="field"><span>Prescribed load this semester (units)</span><input name="prescribedUnits" type="number" inputmode="numeric" min="0" max="40" value="${st.prescribedUnits}" required></label>
      <label class="field"><span>Grading periods (comma-separated)</span><input name="periods" value="${esc(st.periods.join(', '))}" required></label>
      <label class="field"><span>Default period weights in % (same order)</span><input name="periodWeights" value="${esc(st.periodWeights.join(', '))}" required></label>
      <p class="hint">Follows the USTP Student Handbook 2023: 1.00 (97–100%) to 3.00 (75%) passing, 3.25–3.50 Conditional, 3.75 / 4.00 / 5.00 Failed. Default final grade = ⅓ Midterm + ⅔ Final. If an instructor uses ½ + ½, change it for that subject under Progress → Grades → Edit weights.</p>
      <h3 class="mt">Focus timer</h3>
      <div class="two">
        <label class="field"><span>Focus (min)</span><input name="focusMin" type="number" inputmode="numeric" min="1" max="180" value="${st.focusMin}" required></label>
        <label class="field"><span>Break (min)</span><input name="breakMin" type="number" inputmode="numeric" min="1" max="60" value="${st.breakMin}" required></label>
      </div>
      <h3 class="mt">Attendance</h3>
      <div class="two">
        <label class="field"><span>Semester started on</span><input name="semStart" type="date" value="${st.semStart || ''}"></label>
        <label class="field"><span>Semester length (weeks)</span><input name="semWeeks" type="number" inputmode="numeric" min="1" max="30" value="${st.semWeeks}" required></label>
        <label class="field"><span>Count excused absences?</span>${sel('countExcused', [['no', 'No'], ['yes', 'Yes']], st.countExcused ? 'yes' : 'no')}</label>
      </div>
      <p class="hint">The start date drives the semester arc on Home. The handbook says a semester has at least 18 weeks. Turn on "Count excused absences" if your instructor counts them toward the 17% limit.</p>
      <h3 class="mt">Reminders</h3>
      <label class="field"><span>Early reminder (hours before a deadline)</span><input name="remindHours" type="number" inputmode="numeric" min="2" max="168" value="${st.remindHours}" required></label>
      <p class="hint">You'll also get a reminder 1 hour before.</p>
      <div class="actions"><button class="btn primary" type="submit">Save settings</button></div>
    </form>
    <div class="card"><h3>Notifications</h3><p class="small muted">${notifStatus()}</p>
      ${'Notification' in window && Notification.permission === 'default' ? '<div class="actions"><button class="btn" data-act="notif-on">Turn on notifications</button></div>' : ''}
    </div>
    <div class="card"><h3>Subjects</h3>
      ${S.subjects.map(s => `<button class="row-btn" data-act="edit-subject" data-id="${s.id}" style="--c:${s.color}"><span class="dotc"></span><span class="grow"><b>${esc(s.code)}</b><small class="ellip">${esc(s.name)}</small></span><span class="chev">›</span></button>`).join('')}
      <div class="actions"><button class="btn" data-act="add-subject">+ Add subject</button></div>
    </div>
    <div class="card"><h3>PIN lock</h3>
      <p class="small muted">${st.pinHash ? 'On. The app asks for your PIN when opened, or after 1 minute in the background.' : 'Off. Add a PIN if other people use your phone.'}</p>
      <div class="actions"><button class="btn" data-act="pin-set">${st.pinHash ? 'Change PIN' : 'Set a PIN'}</button>${st.pinHash ? '<button class="btn danger-text" data-act="pin-remove">Turn off PIN lock</button>' : ''}</div>
    </div>
    <div class="card"><h3>Danger zone</h3><p class="small muted">Erase everything on this device and start fresh.</p><div class="actions"><button class="btn danger-text" data-act="reset-all">Erase all data</button></div></div>`;
}

function subjectForm(s) {
  const isNew = !s;
  const v = s || { code: '', name: '', units: 3, color: COLORS.find(c => !S.subjects.some(x => x.color === c)) || COLORS[0] };
  const palette = COLORS.includes(v.color) ? COLORS : [v.color, ...COLORS];
  openSheet(isNew ? 'Add subject' : 'Edit subject', `
    <div class="two"><label class="field"><span>Code</span><input name="code" required maxlength="16" value="${esc(v.code)}" placeholder="IT326"></label><label class="field"><span>Units</span><input name="units" type="number" inputmode="decimal" min="0" max="12" step="0.5" value="${v.units ?? 3}" required></label></div>
    <label class="field"><span>Name</span><input name="name" required maxlength="100" value="${esc(v.name)}" placeholder="Subject title"></label>
    <div class="field"><span>Color</span><div class="swatches">${palette.map(c => `<label><input type="radio" name="color" value="${c}" ${c === v.color ? 'checked' : ''}><span style="--c:${c}"></span></label>`).join('')}</div></div>
    <div class="actions"><button class="btn primary" type="submit">${isNew ? 'Add subject' : 'Save changes'}</button>
    ${isNew ? '' : `<button type="button" class="btn danger-text" data-act="del-subject" data-id="${s.id}">Delete subject</button>`}</div>`, {
    onSubmit: d => {
      const data = { code: d.code.trim(), name: d.name.trim(), color: d.color || v.color, units: +d.units || 0 };
      if (isNew) {
        const id = uid();
        S.subjects.push({ id, ...data });
        S.components[id] = [{ name: 'Quizzes', weight: 20 }, { name: 'Activities / Labs', weight: 30 }, { name: 'Major Exam', weight: 50 }];
      } else Object.assign(s, data);
      save(); render(); toast('Subject saved');
    },
  });
}

function pinForm() {
  openSheet(S.settings.pinHash ? 'Change PIN' : 'Set a PIN', `
    <p class="hint">4–8 digits. There is no way to recover a forgotten PIN except erasing the app's data, so keep a backup.</p>
    <label class="field"><span>New PIN</span><input name="p1" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="new-password"></label>
    <label class="field"><span>Repeat PIN</span><input name="p2" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="new-password"></label>
    <div class="actions"><button class="btn primary" type="submit">Save PIN</button></div>`, {
    onSubmit: d => {
      if (d.p1 !== d.p2) { toast("PINs don't match"); return false; }
      const salt = uid();
      hashPin(d.p1, salt).then(h => { S.settings.pinHash = h; S.settings.pinSalt = salt; save(); render(); toast('PIN lock is on'); });
    },
  });
}

async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  if (window.crypto?.subtle) {
    const h = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (const b of data) { h ^= b; h = Math.imul(h, 16777619) >>> 0; }
  return 'f' + h.toString(16);
}

// ----- Backup -----
function viewBackup() {
  const lb = S.settings.lastBackup;
  return `<div class="card"><h3>Export</h3>
      <p class="small muted">Saves everything (tasks, schedule, grades, notes and photos) into one file. On iPhone, choose <b>Save to Files</b>. Keep it somewhere private.</p>
      <p class="small" style="margin-top:8px">${lb ? 'Last backup: ' + new Date(lb).toLocaleString() : '<span class="warn">No backup yet</span>'}</p>
      <div class="actions"><button class="btn primary" data-act="export">💾 Export backup</button></div>
    </div>
    <div class="card"><h3>Restore</h3>
      <p class="small muted">Replace the data on this device with a backup file. Your current PIN stays the same.</p>
      <div class="actions"><button class="btn" data-act="import">📂 Restore from file</button></div>
    </div>
    <div class="card"><h3>Storage</h3><p class="small muted" id="storage-est">Checking…</p></div>`;
}
async function fillStorageEstimate() {
  const el = $('#storage-est');
  if (!el) return;
  try {
    const persisted = await navigator.storage?.persisted?.();
    const est = await navigator.storage?.estimate?.();
    const u = est?.usage, size = u == null ? '?' : u < 1048576 ? Math.max(1, Math.round(u / 1024)) + ' KB' : (u / 1048576).toFixed(1) + ' MB';
    el.textContent = `About ${size} used on this device.${persisted ? ' Storage is marked as persistent.' : ''}`;
  } catch { el.textContent = 'Storage info is not available.'; }
}

function viewAbout() {
  return `<div class="card"><h3>Where your data lives</h3>
      <p>🔒 Everything you enter is saved <b>only on this device</b>, inside SemTrack's own storage.</p>
      <p>🚫 No account, no server, no tracking or analytics. The app is technically blocked from sending data to any other website.</p>
      <p>🏫 The one exception is <b>Google Classroom sync</b>, only if you turn it on. It reads your classwork from Google (read-only). Nothing from SemTrack is uploaded, and the sign-in stays on this phone.</p>
      <p>📱 Data does <b>not</b> sync between devices. Your iPhone and laptop each keep their own copy.</p>
      <p>⚠️ Deleting the Home Screen app or clearing Safari website data erases your data. Export a backup regularly.</p>
      <p>🔑 The PIN lock is a privacy screen against people using your phone. It does not encrypt the data.</p>
    </div>
    <div class="card"><h3>Reminders on iPhone</h3>
      <p class="small muted">Web apps can only show notifications while they're running. For alarms that always go off, open a task and tap <b>Add to iPhone Calendar</b>. It adds alarms 1 day and 1 hour before the deadline.</p>
    </div>
    <p class="tiny muted" style="text-align:center">SemTrack v${APP_VERSION}</p>`;
}

// ----- Capstone guide (offline advice) -----
// Two kinds of content: rules summarised from the CITC "Formatting and Submission Guidelines for Undergraduate
// and Graduate Theses and Capstone Projects", 3rd ed. (tagged with their article/section), and general
// capstone advice (no tag). The adviser and the department's latest template always win.
const CG_TABS = [['steps', 'Roadmap'], ['chapters', 'Chapters'], ['citc', 'CITC format'], ['defense', 'Defense'], ['help', 'Stuck?'], ['calc', 'Calculators']];
const cgL = (id, label) => `<button class="link" data-act="cg-open" data-id="${id}">${label}</button>`;
const CG_INTRO = {
  steps: '<p class="hint intro">The usual path through Capstone 1, from forming a group to the approved proposal. Your syllabus and adviser set the real dates.</p>',
  chapters: '<p class="hint intro">What goes into each proposal chapter. Rules from the CITC guidelines are tagged 📘; the rest is general advice used by most IT capstones.</p>',
  citc: '<p class="hint intro">📘 Summary of the CITC Formatting and Submission Guidelines (3rd edition). If your adviser or the department gives a newer template, follow that.</p>',
  defense: '<p class="hint intro">Preparing for your title or proposal defense, and the questions panels ask most.</p>',
  help: '<p class="hint intro">Common capstone problems and what to do about them.</p>',
};
const CG = [
  // ---------- Roadmap ----------
  { id: 'overview', tab: 'steps', ico: '🗺️', title: 'How Capstone 1 usually goes', sum: 'The stages and a typical 18-week timeline',
    body: `<ol>
      <li><b>Weeks 1–3: group and title.</b> Form the group, agree on roles, list 3 project ideas with a real client or beneficiary.</li>
      <li><b>Weeks 3–5: title defense.</b> The panel approves one title, or asks you to adjust it.</li>
      <li><b>Weeks 5–12: Chapters 1–3.</b> Write, consult your adviser every 1–2 weeks, revise.</li>
      <li><b>Weeks 13–16: proposal defense.</b> Present the problem, objectives, design and plan.</li>
      <li><b>Weeks 17–18: revisions and approval.</b> Fix the panel's comments and get signatures.</li></ol>
      <p>Capstone 2 (next semester) is usually building, testing and evaluating the system, then writing Chapters 4–6: ${cgL('headings', 'Results and Discussion, Summary and Conclusion, Recommendations')}.</p>
      <p class="tiny muted">Tick off each step in the Milestones list on the Capstone page to see the next tip there.</p>` },
  { id: 'group', tab: 'steps', ico: '👥', title: 'Forming your group', sum: 'Roles, rules and tools that prevent fights later',
    body: `<p>Pick groupmates for <b>reliability and schedule</b>, not just friendship. Give everyone a clear role:</p>
      <ul><li><b>Project manager / leader:</b> deadlines, talks to the adviser and client.</li>
      <li><b>Lead developer:</b> architecture and most of the code.</li>
      <li><b>Documentation lead:</b> manuscript, formatting, references.</li>
      <li><b>QA / tester:</b> test cases, evaluation survey, data.</li>
      <li><b>Network engineer</b> (Track 1 projects): topology, IP plan, configs.</li></ul>
      <p>Everyone still writes and must be able to explain every part during the defense.</p>`,
    checks: ['Roles agreed and written down', 'Weekly meeting day and time fixed', 'Shared folder (Drive) for the manuscript', 'Code on GitHub with every member added', 'Group chat for capstone only', 'Agreement on what happens if someone misses deadlines'] },
  { id: 'title', tab: 'steps', ico: '💡', title: 'Choosing a project and title', sum: 'What makes a title pass, and red flags',
    body: `<p><b>A good capstone project has:</b></p>
      <ul><li>A <b>real client or beneficiary</b> with a real problem you can prove (an office on campus, a barangay, an LGU office, a small business, a school).</li>
      <li>A scope your group can <b>finish in two semesters</b> with the skills you have.</li>
      <li>Something <b>better or different</b> from existing systems, which you can show in a comparison table.</li>
      <li>Data and access you can actually get: interviews, records, permission to test.</li></ul>
      <p><b>Red flags panels reject:</b> a plain "management system" with nothing new, hardware you can't afford, data you can't get, a client who hasn't agreed, or a scope that's too big.</p>
      <p><b>Title pattern:</b> <i>Name: A [type of system] for [what it does] of/in [whom or where]</i>, for example "NetWatch: A Web-Based Network Monitoring and Alert System for the CITC Computer Laboratories". Every word in your title should be something you can define and defend.</p>
      <p>Bring <b>3 titles</b> to the title defense. For Track 1 starters see ${cgL('track1', 'network project ideas')}.</p>`,
    checks: ['3 candidate titles written', 'Client or beneficiary identified for each', 'Talked to the client about the problem', 'Checked 3–5 existing systems for each idea', 'Confirmed the group can build it with known tools'] },
  { id: 'track1', tab: 'steps', ico: '🌐', title: 'Project ideas for Track 1 (networking)', sum: 'Starters for Network Design and Administration',
    body: `<p>Ideas to adapt to a real client. Ask your adviser early whether a pure network design counts, or whether you need a software system too.</p>
      <ul><li><b>Network monitoring and alerts</b> for a lab or office: device up/down, bandwidth, SMS or email alerts (SNMP, ping, a web dashboard).</li>
      <li><b>Network automation:</b> automatic config backups and compliance checks for switches and routers (Python, Netmiko, Ansible).</li>
      <li><b>Network redesign</b> for a school or LGU office: as-is assessment, VLANs, IP plan, security, cost, simulated in Packet Tracer or GNS3.</li>
      <li><b>IP address management (IPAM)</b> and asset inventory with a helpdesk ticket system.</li>
      <li><b>Captive portal and bandwidth management</b> for public or barangay Wi-Fi.</li>
      <li><b>Server-room monitoring</b> with IoT sensors (temperature, humidity, power) and alerts.</li>
      <li><b>Security log monitoring</b> for a small network using open-source tools.</li></ul>
      <p>The ${'<button class="link" data-act="go" data-go="tools">Networking tools</button>'} subnet calculator helps with your IP addressing plan.</p>` },
  { id: 'titledef', tab: 'steps', ico: '🎤', title: 'Title defense', sum: 'What the panel checks and how to prepare',
    body: `<p>The panel wants to know: <b>is the problem real, is it feasible, is it new enough, and who benefits?</b></p>
      <p>For each title prepare a one-page concept: problem (with evidence), client, general objective, main features, existing similar systems and what's different, tools you'll use.</p>
      <p>Keep slides short (5–7 per title). Expect "How is this different from…?" and "Has the client agreed?". Write down every comment, then turn them into tasks right away.</p>
      <p>More in ${cgL('answer', 'answering panel questions')}.</p>` },
  { id: 'consult', tab: 'steps', ico: '🗣️', title: 'Getting the most from consultations', sum: 'Make every meeting with your adviser count',
    body: `<ul><li>Never go empty-handed: bring the latest draft with <b>changes highlighted</b> since last time.</li>
      <li>Bring a short list of specific questions ("Is our scope okay without the mobile app?").</li>
      <li>Log the meeting in SemTrack right after (Capstone → Consultations). Action items become tasks automatically.</li>
      <li>Before leaving, confirm what's due and when.</li>
      <li>Send a short thank-you message that sums up the agreed changes, so you both have a record.</li>
      <li>Consult at least every 2 weeks. If it's been longer, the Capstone page warns you.</li></ul>` },
  { id: 'sources', tab: 'steps', ico: '🔎', title: 'Finding sources for your review', sum: 'Where to search and how to keep track',
    body: `<ul><li><b>Google Scholar</b> (use "Cited by" and "Related articles"), <b>ResearchGate</b>, <b>IEEE Xplore</b> and <b>ACM</b> abstracts, <b>Philippine E-Journals</b> (ejournals.ph), and thesis repositories of other universities.</li>
      <li>Prefer recent sources. Many advisers want most of them from the <b>last 5–10 years</b>; ask yours.</li>
      <li>Get both <b>foreign and local</b> studies, plus existing systems you can compare.</li>
      <li>Keep a <b>review matrix</b>: author, year, title, method, key finding, and how it relates to your project. Writing Chapter 2 becomes much easier.</li>
      <li>Use <b>Zotero</b> (free) to store sources and produce APA 7 citations.</li>
      <li>Never cite something you haven't read, and never use a reference an AI tool gave you without finding the real source (${cgL('ai', 'CITC AI rules')}).</li></ul>` },
  { id: 'writing', tab: 'steps', ico: '✍️', title: 'Writing tips', sum: 'Tone, tense and habits that save revisions', citc: 'Art. 4',
    body: `<ul><li>📘 Chapters from Introduction to Recommendations are written in the <b>third person</b> ("the researchers", "the proponents", never "we").</li>
      <li>In a proposal, describe what you <i>will</i> do (future tense). After building and testing, describe what you <i>did</i> (past tense).</li>
      <li>One idea per paragraph. Start with the main point, then support it with evidence and a citation.</li>
      <li>Define each acronym the first time you use it. 📘 If you have 5 or more, add an Acronyms and Abbreviations page (${cgL('prelim', 'preliminary pages')}).</li>
      <li>Use the same term for the same thing everywhere (don't switch between "system", "app" and "platform").</li>
      <li>Every table and figure must be mentioned in the text before it appears.</li>
      <li>Write the ugly first draft fast, then revise. Use the Focus timer for 25-minute writing sprints.</li></ul>` },
  { id: 'ai', tab: 'steps', ico: '🤖', title: 'Using AI tools (CITC rules)', sum: 'What is allowed, what is not, and the disclosure certificate', citc: 'Sec. 11.2',
    body: `<p><b>Allowed:</b> grammar and style help, brainstorming, organising your thoughts, and help debugging code, as long as you document your own approach to the problem. AI summaries of sources must be checked against the original.</p>
      <p><b>Not allowed:</b> AI-written text or whole sections without real human work on them, copying AI answers as final content, AI-generated or fake references, and AI-made data or results.</p>
      <p><b>You must attach an AI Disclosure Certificate</b> as an appendix: the tools used (for example Grammarly, ChatGPT, QuillBot), what you used them for, a statement that nothing AI-generated was submitted without checking, and the signatures of the students and the adviser.</p>
      <p>Not disclosing AI use can count as academic misconduct. Keep a simple log of when and how your group used AI tools so the certificate is easy to fill in.</p>`,
    checks: ['Group agrees which AI uses are okay', 'AI use log started', 'Every reference checked against the real source', 'AI Disclosure Certificate added to the appendices'] },
  { id: 'revisions', tab: 'steps', ico: '🔁', title: 'After the defense: revisions', sum: 'Turn panel comments into a clean approval',
    body: `<ul><li>Right after the defense, combine the notes of everyone in the group into one list. Ask the panel for their written comments if they have them.</li>
      <li>Add each comment as a <b>revision note</b> on the right chapter (Capstone → Chapters). Tick each one off as you fix it.</li>
      <li>Make a <b>matrix of revisions</b>: comment, panel member, what you changed, and the page. Panels and advisers commonly ask for this when you resubmit.</li>
      <li>If you disagree with a comment, ask your adviser how to respond. Don't just ignore it.</li>
      <li>Have the approval page signed (📘 FM-USTP-ACAD-11, wet signatures; see ${cgL('prelim', 'preliminary pages')}).</li></ul>` },

  // ---------- Chapters ----------
  { id: 'ch1', tab: 'chapters', ico: '1️⃣', title: 'Chapter I – Introduction', sum: 'Background, significance, objectives, scope', citc: 'Sec. 4.3–4.4',
    body: `<p>📘 CITC's preferred sections for the Introduction:</p>
      <ol><li><b>1.1 Background of the Study:</b> go from the general to your specific problem: the wider situation, then the local one, then your client's actual problem with evidence (interviews, numbers, citations). End with what the project will do about it.</li>
      <li><b>1.2 Significance of the Study:</b> who benefits and how: the client, the users, the school or community, and future researchers.</li>
      <li><b>1.3 Objectives of the Study:</b> one <b>general objective</b>, then <b>specific objectives</b> that are measurable. Start each with a verb: <i>to design, to develop, to implement, to test, to evaluate</i>. Each specific objective should match a feature or a measurable result.</li>
      <li><b>1.4 Scope and Limitations of the Study:</b> what the system covers (users, modules, platform, place, time), and what it does <b>not</b> do and why.</li></ol>
      <p>📘 A <b>Statement of the Problem</b> may also be included. Ask your adviser where they want definitions of terms and the conceptual framework.</p>
      <p><b>Common mistakes:</b> a background with no evidence, objectives that can't be measured ("to make it efficient"), a scope that says "all", and limitations written as excuses.</p>`,
    checks: ['Background ends with the specific problem of the client', 'Problem backed by evidence and citations', 'General objective in one sentence', 'Every specific objective starts with a verb and is measurable', 'Significance names each beneficiary', 'Scope lists users, modules and platform', 'Limitations say what is excluded and why', 'Written in third person', 'Headings follow the CITC heading format'] },
  { id: 'ch2', tab: 'chapters', ico: '2️⃣', title: 'Chapter II – Review of Literature', sum: 'Related studies, existing systems and the gap', citc: 'Sec. 4.3',
    body: `<p>📘 CITC's main heading for this chapter is <b>REVIEW OF LITERATURE</b>.</p>
      <ul><li>Group your sources by <b>theme</b> (for example: the problem, the technology, similar systems), not one paragraph per source.</li>
      <li>For each source say what it found <b>and how it relates to your project</b>.</li>
      <li>Include a <b>comparison table of existing systems</b>: features as rows, systems as columns, your proposed system last. Panels love this because it shows what's new.</li>
      <li>End with a <b>synthesis</b>: what the studies agree on, what's missing (the gap), and how your project fills it.</li>
      <li>Add a conceptual or theoretical framework if your adviser wants it here (often an Input–Process–Output diagram).</li></ul>
      <p><b>Common mistakes:</b> summaries with no connection to your project, old sources, claims with no citation, and copy-pasted text (it shows up in the ${cgL('plagiarism', 'similarity check')}).</p>
      <p>Finding sources: ${cgL('sources', 'where to search')}.</p>`,
    checks: ['Sources grouped by theme', 'Foreign and local studies included', 'Most sources recent (ask your adviser the year limit)', 'Comparison table of existing systems', 'Synthesis states the gap your project fills', 'Every claim has an APA 7 citation'] },
  { id: 'ch3', tab: 'chapters', ico: '3️⃣', title: 'Chapter III – Methodology', sum: 'How you will build, test and evaluate the project', citc: 'Sec. 4.3',
    body: `<p>📘 CITC's main heading is <b>METHODOLOGY</b>. Typical parts of an IT capstone methodology:</p>
      <ul><li><b>Research design:</b> usually developmental (building and evaluating a system), often with descriptive methods for the survey.</li>
      <li><b>Development method:</b> Agile/Scrum, Waterfall, Prototyping or RAD. Show its diagram with <i>your</i> activities in each phase, and say <b>why</b> it suits your project.</li>
      <li><b>Requirements:</b> functional (what the system does) and non-functional (speed, security, usability), gathered through interviews, observation, documents or surveys.</li>
      <li><b>System design:</b> context diagram, DFD, use case, ERD, architecture, wireframes and, for networks, the topology (${cgL('diagrams', 'diagrams panels expect')}).</li>
      <li><b>Hardware and software requirements</b> and the tools you'll use.</li>
      <li><b>Testing plan:</b> unit, integration, system, and user acceptance testing.</li>
      <li><b>Respondents and sampling:</b> who will evaluate the system and how many (${'<button class="link" data-act="cg-tab" data-v="calc">sample size calculator</button>'}).</li>
      <li><b>Instrument:</b> usually a questionnaire based on <b>ISO/IEC 25010</b> quality characteristics (for example functional suitability, performance efficiency, usability, reliability, security) on a 5-point scale. A 2023 revision of ISO 25010 renamed some of them; ask your adviser which version to follow.</li>
      <li><b>Statistical treatment:</b> weighted mean with an interpretation scale (${'<button class="link" data-act="cg-tab" data-v="calc">Likert calculator</button>'}), percentages. 📘 Formulas follow the ${cgL('equations', 'CITC equation format')}.</li>
      <li><b>Schedule and budget:</b> a Gantt chart and a cost table.</li></ul>`,
    checks: ['Development method chosen and justified', 'Diagram of the method with your own activities', 'Functional and non-functional requirements listed', 'Context diagram, DFD, use case and ERD done', 'Testing plan written', 'Respondents and sample size explained', 'Evaluation questionnaire drafted (ISO 25010)', 'Weighted mean and interpretation scale explained', 'Gantt chart and budget included'] },
  { id: 'diagrams', tab: 'chapters', ico: '📐', title: 'Diagrams panels expect', sum: 'Which diagrams to draw and how to keep them consistent', citc: 'Art. 6',
    body: `<ul><li><b>Context diagram</b> (the whole system as one process with its external users).</li>
      <li><b>Data flow diagram</b> level 1 (main processes and data stores).</li>
      <li><b>Use case diagram</b> (what each type of user can do).</li>
      <li><b>Entity relationship diagram</b> (tables, keys and relationships).</li>
      <li><b>System architecture</b> (client, server, database, APIs, devices).</li>
      <li><b>Network diagrams</b> for Track 1: physical and logical topology, IP addressing and VLAN tables.</li>
      <li><b>Wireframes or mockups</b> of the main screens.</li></ul>
      <p>Keep names the same across all diagrams: the data stores in the DFD should match the tables in the ERD. Free tools: draw.io (diagrams.net), Figma, Packet Tracer.</p>
      <p>📘 Label each one "Figure 3.1." with the caption below it (${cgL('figures', 'figure rules')}).</p>` },
  { id: 'network', tab: 'chapters', ico: '🛰️', title: 'For a network-focused capstone', sum: 'What to include when the project is a network',
    body: `<ul><li><b>As-is assessment:</b> the current topology, devices, problems, with measurements (speed tests, downtime logs, user complaints).</li>
      <li><b>Proposed design (to-be):</b> topology, VLAN plan, IP addressing plan with room for growth (use VLSM), routing, and security (ACLs, port security, separate guest network).</li>
      <li><b>Bill of materials:</b> devices, cables and licenses, with costs.</li>
      <li><b>Simulation:</b> build it in Packet Tracer or GNS3 before any real deployment.</li>
      <li><b>Testing:</b> connectivity (ping, traceroute), throughput (iperf), failover, and security tests, each with expected and actual results.</li>
      <li><b>Evaluation</b> by the network admin or users, using a questionnaire and weighted mean.</li></ul>
      <p>The ${'<button class="link" data-act="go" data-go="tools">Networking tools</button>'} subnet calculator shows the network, broadcast and host range for each subnet.</p>` },

  // ---------- CITC format ----------
  { id: 'page', tab: 'citc', ico: '📄', title: 'Paper, margins, font, spacing', sum: 'The basic page setup', citc: 'Art. 1, Sec. 4.1',
    body: `<ul><li><b>Paper:</b> A4 white bond, at least 80 gsm.</li>
      <li><b>Margins:</b> top 2.50 cm, bottom 2.50 cm, right 2.50 cm, <b>left 3.80 cm</b> (for binding).</li>
      <li><b>Font:</b> Book Antiqua, 12 pt, black, regular, normal scaling and spacing, including page numbers.</li>
      <li><b>Alignment:</b> justified.</li>
      <li><b>Paragraphs:</b> first line indented 1.25 cm, <b>single spacing</b> throughout, including between paragraphs.</li>
      <li>No underlining for emphasis or definitions; use italics or bold when needed. Avoid unnecessary symbols.</li></ul>
      <p class="tiny muted">Tip: set these once in a Word or Google Docs template that the whole group uses.</p>` },
  { id: 'headings', tab: 'citc', ico: '🔠', title: 'Chapter headings and subsections', sum: 'Chapter titles, numbering and the 3 heading levels', citc: 'Sec. 4.2–4.4',
    body: `<p><b>Each chapter starts on a new page</b> with two centered, bold, uppercase lines: <i>Chapter I</i> (Roman numeral) on the top line, then the chapter title.</p>
      <p>Preferred chapter titles: INTRODUCTION · REVIEW OF LITERATURE · METHODOLOGY · RESULTS AND DISCUSSION · SUMMARY AND CONCLUSION · RECOMMENDATIONS. REFERENCES is formatted like a main heading but not numbered as a chapter.</p>
      <p>At most <b>3 levels</b> below the chapter heading:</p>
      <ol><li><b>Major subsection</b> (numbered, e.g. 1.1): left, bold, Title Case, 4 spaces below the main heading.</li>
      <li><b>Minor subsection</b> (numbered, e.g. 1.1.1): left, bold, Title Case, 3 spaces below the major subsection.</li>
      <li><b>Paragraph heading</b> (not numbered): indented 1.25 cm, <b><i>bold italic, sentence case</i></b>, ends with a period, and the paragraph continues on the same line after 2 spaces.</li></ol>
      <p>A heading longer than half the page is split with the longer line on top, single-spaced, flush left.</p>` },
  { id: 'prelim', tab: 'citc', ico: '📑', title: 'Preliminary pages', sum: 'Order, title page, approval page, acknowledgment', citc: 'Art. 3',
    body: `<p><b>Order</b> (each on a new page): Title page · Disclaimer · Acknowledgement · Dedication (optional) · Table of Contents · List of Tables · List of Figures · List of Equations · Acronyms and Abbreviations (if 5 or more) · Abstract.</p>
      <p><b>Approval page:</b> one page using the official form <b>FM-USTP-ACAD-11</b> (latest approved version), signed with <b>wet signatures</b>. Signatories are written in full with middle initial, uppercase and bold, without titles like "Engr." or "Dr." (post-nominals like PhD are fine), designated as Member, Adviser, Chair or Dean. The list in Section 3.1 doesn't place it; ask your adviser where it goes (usually right after the title page).</p>
      <p><b>Title page</b> (all bold, uppercase, centered): the title as an inverted pyramid on the top line; then SUBMITTED TO THE FACULTY OF THE DEPARTMENT OF INFORMATION TECHNOLOGY, COLLEGE OF INFORMATION TECHNOLOGY AND COMPUTING; BY; the authors' full names (first name, <b>full middle name</b>, surname); IN PARTIAL FULFILLMENT OF THE REQUIREMENTS FOR THE DEGREE OF; BACHELOR OF SCIENCE IN INFORMATION TECHNOLOGY; and the month and year of submission.</p>
      <p><b>Acknowledgment:</b> title centered, bold, uppercase on the top line, 3 spaces before the text, justified, at most <b>5 pages</b>, first or third person, no pictures, Filipino words italicised or in quotes.</p>
      <p><b>Table of Contents:</b> no dots or dashes between items and page numbers; a "PAGE" heading (underlined) over the page column, repeated on every page; double space between entries; subsections indented 1.25 cm per level. Lists of tables and figures work the same way with TABLE/FIGURE and PAGE columns.</p>` },
  { id: 'abstract', tab: 'citc', ico: '🧾', title: 'Abstract', sum: '150–250 words, one paragraph, with keywords', citc: 'Sec. 3.8',
    body: `<ul><li><b>150 to 250 words</b>, fits on one page, justified, single-spaced, no paragraph indent, in clear English.</li>
      <li>One continuous paragraph covering: background or problem, objective, methods, results, and conclusion.</li>
      <li>Then <b>3 to 5 keywords</b>, separated by commas, lowercase (except proper nouns and acronyms), not bold or italic.</li>
      <li><b>Not allowed:</b> citations, footnotes, tables, figures, equations, subheadings or bullet points.</li></ul>
      <p class="tiny muted">At proposal stage you have no results yet; ask your adviser whether they want an abstract now or only in the final manuscript.</p>` },
  { id: 'tables', tab: 'citc', ico: '▦', title: 'Tables', sum: 'Numbering, title, lines and entries', citc: 'Art. 5',
    body: `<ul><li>Number by chapter: <b>Table 3.2.</b> is the 2nd table in Chapter 3. Write "Table", never "Tab.". Tables are numbered separately from figures and equations.</li>
      <li>The title goes <b>above</b> the table, aligned to the left margin, in sentence case and ending with a period, 2 spaces after the label. Example: <i>Table 3.2. Comparison of existing systems.</i></li>
      <li>No side borders: a 1 pt line on top and bottom, and single horizontal lines to separate the header and rows. Avoid too many lines.</li>
      <li>First-level headings in UPPERCASE, second level in Title Case, third level in lowercase; units in parentheses.</li>
      <li>Entries single-spaced and vertically centered; numbers centered with the same decimal places in a column; phrases flush left.</li>
      <li>Notes go below the table; a borrowed table shows its source below it in italics (author, year).</li>
      <li>Place a table after it's mentioned in the text (or in an appendix), aligned left, with 3 spaces before and after.</li></ul>` },
  { id: 'figures', tab: 'citc', ico: '🖼️', title: 'Figures', sum: 'Numbering, caption and placement', citc: 'Art. 6',
    body: `<ul><li>Number by chapter: <b>Figure 3.1.</b> (never "Fig."), separate from tables and equations.</li>
      <li>The caption goes <b>below</b> the figure, aligned to the left margin, sentence case, ending with a period, one space below the figure.</li>
      <li>Notes start with the italic word <i>Note:</i>; a borrowed figure shows <i>Source:</i> with author (or title) and year after the caption.</li>
      <li>Figures should be clear, preferably printed in color, and preferably without borders.</li>
      <li>Place a figure after it's mentioned (or in an appendix), aligned left, with 3 spaces before and after.</li></ul>` },
  { id: 'equations', tab: 'citc', ico: '∑', title: 'Equations', sum: 'How to present formulas like Slovin\'s', citc: 'Art. 7',
    body: `<ul><li>Write equations with letters or symbols, in correct mathematical form. All terms in <i>italics</i>.</li>
      <li>Define every term after the equation: the word "where:" flush left, 3 spaces below the equation, then each term on its own line (definitions in normal text, units in parentheses at the end).</li>
      <li>Number by chapter with a <b>dash</b>: <i>(Equation 3-1)</i>, italic, in parentheses, flush to the right margin opposite the equation. Numbered separately from tables and figures.</li>
      <li>Aligned left, with 3 spaces before the equation and after the last defined term.</li></ul>
      <div class="cg-eq mono small"><i>n</i> = <i>N</i> / (1 + <i>Ne</i>²)<span><i>(Equation 3-1)</i></span></div>
      <div class="small">where:<br><i>n</i> = sample size<br><i>N</i> = population size<br><i>e</i> = margin of error</div>` },
  { id: 'pagination', tab: 'citc', ico: '#️⃣', title: 'Page numbers', sum: 'Roman numerals first, then top-right Arabic numbers', citc: 'Art. 8',
    body: `<ul><li><b>Preliminary pages:</b> lowercase Roman numerals (i, ii, iii), bottom center, 1.25 cm from the bottom edge.</li>
      <li>The <b>title page and approval page</b> are counted but the number isn't shown.</li>
      <li><b>Main body:</b> Arabic numerals at the <b>upper right</b>, 2.5 cm from the right edge and 1.25 cm from the top.</li>
      <li>Pages where a chapter starts (and References, Appendices) are counted but the number isn't shown.</li>
      <li>Landscape pages keep the same number position and sequence as portrait pages.</li></ul>
      <p class="tiny muted">In Word: use section breaks with "Different first page" so chapter-start pages hide their number.</p>` },
  { id: 'appendices', tab: 'citc', ico: '📎', title: 'Appendices', sum: 'Lettering and titles', citc: 'Art. 9, Sec. 11',
    body: `<ul><li>Lettered in order: <b>APPENDIX A</b>, APPENDIX B… at the top line, centered, bold, uppercase.</li>
      <li>The appendix title goes centered below it, bold, Title Case; 5 or more words form an inverted pyramid, single-spaced. 3 spaces before the content.</li>
      <li>Content follows the same rules for text, tables, figures and equations.</li></ul>
      <p><b>Required by CITC:</b> the Plagiarism Check Certificate and the AI Disclosure Certificate. Commonly included too: the client's letter of consent, interview questions, the survey questionnaire, Gantt chart, budget, and the researchers' profiles.</p>` },
  { id: 'citations', tab: 'citc', ico: '📚', title: 'Citations and references (APA 7)', sum: 'Author–date style, and what to do when information is missing', citc: 'Art. 10',
    body: `<p>CITC uses <b>APA 7th edition</b>, author–date style: <i>(Santos, 2023)</i> or <i>Santos (2023)</i>. You are responsible for every reference being correct; panels check them.</p>
      <p><b>When information is missing:</b></p>
      <ul><li>No author: start with the title: <i>(Title, 2023)</i>.</li>
      <li>No date: write <b>n.d.</b>: <i>(Author, n.d.)</i>.</li>
      <li>No title: describe the work in [square brackets].</li>
      <li>No author and no date: <i>(Title, n.d.)</i>.</li>
      <li>No source you can point to (an interview, a message): cite as personal communication in the text only, e.g. <i>(J. Dela Cruz, personal communication, March 3, 2027)</i>, with no reference-list entry.</li></ul>
      <p>Zotero (free) formats APA 7 for you. Check its output anyway.</p>` },
  { id: 'plagiarism', tab: 'citc', ico: '🛡️', title: 'Plagiarism and similarity check', sum: '30% or lower, and the certificate', citc: 'Sec. 11.1',
    body: `<ul><li>Every manuscript goes through a plagiarism checker (Turnitin, Grammarly or the school's tool).</li>
      <li>The acceptable similarity is <b>30% or lower</b>, not counting references, direct quotes and properly cited content. Higher means review, revision or possible disqualification.</li>
      <li>Attach a <b>Plagiarism Check Certificate</b> as an appendix: title, similarity %, date and time of the check, and the adviser's signature.</li>
      <li>Plagiarism includes copying text, images, <b>code</b> or data without citation, paraphrasing without credit, reusing your own work from another course without permission, and using another student's work.</li>
      <li>Minor problems (bad citations) mean revisions; intentional copying can mean a failing grade or disciplinary action.</li></ul>
      <p><b>To lower similarity:</b> close the source and write from your understanding, cite every idea you borrowed, use quotation marks for exact words, and don't paraphrase sentence by sentence.</p>` },
  { id: 'final', tab: 'citc', ico: '📘', title: 'Final hardbound copy', sum: 'Cover, spine and submission date', citc: 'Art. 2',
    body: `<ul><li><b>Hardbound only</b> (no soft or ring binding), <b>dark blue</b> cover for undergraduates, no crocodile-skin texture, covered in transparent plastic, all lettering in <b>gold</b>.</li>
      <li><b>Front cover:</b> full title in uppercase as an inverted pyramid (about 5 cm from the top), USTP logo, authors' full names in uppercase (about 12.5 cm from the top), BACHELOR OF SCIENCE IN INFORMATION TECHNOLOGY (about 9 cm from the bottom), then COLLEGE OF INFORMATION TECHNOLOGY AND COMPUTING and UNIVERSITY OF SCIENCE AND TECHNOLOGY OF SOUTHERN PHILIPPINES with the campus, then the date (about 5 cm from the bottom).</li>
      <li><b>Spine:</b> CITC (between gold lines, near the top), <b>BSIT</b> (about 5 cm from the top), the authors' <b>surnames</b> in uppercase separated by commas, and the year (about 5 cm from the bottom).</li>
      <li><b>Date shown:</b> the month and year your adviser submits grades, not the day you submit. For a 2nd semester that's <b>MAY or JUNE</b>; for a 1st semester, JANUARY.</li></ul>
      <p class="tiny muted">The hardbound copy is usually for the final manuscript (after Capstone 2). Ask whether the proposal needs one.</p>` },
  { id: 'ip', tab: 'citc', ico: '⚖️', title: 'Who owns your capstone?', sum: 'Intellectual property rules', citc: 'Art. 12',
    body: `<p>Work done as a course requirement is <b>owned by the students</b>, except when it made substantial use of university resources, or when the university substantially funded it or gave you a grant for it. Research contracts follow their own terms.</p>
      <p>USTP (through its technology transfer office) may offer to help commercialise student-owned work if you agree to assign it, with revenue sharing. Your authorship is always credited.</p>
      <p class="tiny muted">Source cited in the guidelines: BOR Resolution No. 197, s. 2025.</p>` },
  { id: 'fmtcheck', tab: 'citc', ico: '✅', title: 'Before you print: format check', sum: 'A final pass over the whole manuscript', citc: 'All articles',
    body: '<p>Go through this list for the full manuscript before printing or submitting.</p>',
    checks: ['A4, margins 2.5 / 2.5 / 2.5 cm and 3.8 cm left', 'Book Antiqua 12 pt everywhere, including page numbers', 'Justified, single-spaced, 1.25 cm first-line indent', 'Each chapter on a new page with "Chapter I" + uppercase title', 'At most 3 heading levels, numbered correctly', 'Preliminary pages in the CITC order', 'Approval page on FM-USTP-ACAD-11 with wet signatures', 'Table titles above, figure captions below, numbered by chapter', 'Equations numbered (Equation 3-1) with "where:" definitions', 'Roman numerals for preliminary pages, top-right Arabic numbers in the body', 'Every in-text citation is in the reference list (APA 7)', 'Similarity 30% or lower, certificate attached', 'AI Disclosure Certificate attached', 'Third person throughout the main chapters', 'Spell check and one full read-through by someone else'] },

  // ---------- Defense ----------
  { id: 'prep', tab: 'defense', ico: '🖥️', title: 'Preparing your presentation', sum: 'Slides, timing and rehearsal',
    body: `<ul><li>Ask how long you'll have (often 15–20 minutes plus questions) and plan about one slide per minute.</li>
      <li><b>Flow:</b> title → problem and evidence → objectives → scope → existing systems comparison → methodology → design diagrams → prototype or demo (if any) → schedule → closing.</li>
      <li>One idea per slide, large text (at least 24 pt), more diagrams and fewer paragraphs. Don't read your slides.</li>
      <li>Split the presentation among members, but <b>everyone must be able to answer about any part</b>.</li>
      <li>Rehearse out loud at least 3 times with a timer, once in front of someone who will ask hard questions.</li>
      <li>Practice the panel questions in the drill above until you can answer each in under a minute.</li></ul>` },
  { id: 'day', tab: 'defense', ico: '📋', title: 'Defense day checklist', sum: 'What to bring and do on the day',
    body: '<p>Prepare the day before, then check again in the morning.</p>',
    checks: ['Printed copies for each panelist (ask how many)', 'Laptop fully charged, with charger', 'Slides on the laptop, a USB drive and cloud storage', 'HDMI or adapter for the projector', 'Demo works offline, with sample data ready', 'Approval and evaluation forms', 'Formal attire', 'Arrive 30 minutes early and test the projector', 'One member assigned to write down every comment', 'Water and a pen'] },
  { id: 'answer', tab: 'defense', ico: '💬', title: 'How to answer panel questions', sum: 'Stay calm, be brief, write everything down',
    body: `<ul><li>Listen to the whole question. Pause, then answer briefly and directly.</li>
      <li>Decide beforehand who answers which area (technical, methodology, documentation) so you don't all talk at once.</li>
      <li>If you don't know: be honest. "Thank you, we will look into that and include it in our revisions" is better than guessing.</li>
      <li>Never argue. If a panelist misunderstood, politely point to the page or slide: "In our scope on page 5, we stated…".</li>
      <li>Thank the panel for each suggestion and write it down.</li>
      <li>Afterwards, turn the comments into revision notes the same day (${cgL('revisions', 'after the defense')}).</li></ul>` },

  // ---------- Stuck? ----------
  { id: 'h-adviser', tab: 'help', ico: '⌛', title: 'My adviser isn\'t replying', sum: 'Follow up without being annoying',
    body: `<ul><li>Send one short, polite message with exactly what you need and by when: "Good day, Ma'am/Sir. May we ask for feedback on our revised Chapter 1 (attached) before our March 10 deadline? Thank you."</li>
      <li>Go during consultation hours or ask the capstone coordinator for the schedule.</li>
      <li>Log every attempt in Consultations, even unanswered ones. It's your record if deadlines slip.</li>
      <li>Meanwhile keep working on parts that don't need approval (diagrams, review of literature, the prototype).</li></ul>` },
  { id: 'h-member', tab: 'help', ico: '🙄', title: 'A groupmate isn\'t contributing', sum: 'Handle it early and fairly',
    body: `<ul><li>Talk to them privately first; there may be a real reason (work, family, health).</li>
      <li>Give small, specific tasks with dates, tracked where everyone can see them.</li>
      <li>Keep a contribution record (who did what, when). Peer evaluations often ask for this.</li>
      <li>If nothing changes, tell your adviser <b>early</b>, with your record, not the week before the defense.</li></ul>` },
  { id: 'h-rejected', tab: 'help', ico: '❌', title: 'Our title was rejected', sum: 'Use the feedback instead of starting over',
    body: `<ul><li>Ask exactly why: scope, novelty, feasibility, or no real client?</li>
      <li>Often you can fix the same idea: narrow the scope, add a feature that existing systems lack, or find a client who has the problem.</li>
      <li>Use your backup titles, improved with the panel's comments.</li>
      <li>Re-read ${cgL('title', 'choosing a title')} before the next try.</li></ul>` },
  { id: 'h-rrl', tab: 'help', ico: '📭', title: 'I can\'t find enough related studies', sum: 'Ways to widen your search',
    body: `<ul><li>Search with synonyms, and search the <b>problem</b> and the <b>technology</b> separately ("queue management", "SMS notification", "web-based monitoring").</li>
      <li>Look for the same problem in other places, like other schools or other countries.</li>
      <li>Check the reference lists of the best papers you found, and Google Scholar's "Cited by".</li>
      <li>Search thesis repositories of other Philippine universities.</li>
      <li>Ask your adviser for 2–3 starting sources.</li></ul>` },
  { id: 'h-block', tab: 'help', ico: '🧱', title: 'I don\'t know what to write', sum: 'Get past a blank page',
    body: `<ul><li>Write the headings first (from ${cgL('ch1', 'the chapter guides')}), then 3 bullet points under each.</li>
      <li>Start with the easiest section, not the first one.</li>
      <li>Write a rough draft without editing, then fix it the next day.</li>
      <li>Read the same section in 2 approved theses to see the structure. Never copy the words.</li>
      <li>Use a 25-minute <button class="link" data-act="go" data-go="focus">focus session</button>: one section per session.</li></ul>` },
  { id: 'h-scope', tab: 'help', ico: '📏', title: 'The panel says our scope is too big or too small', sum: 'Adjusting scope',
    body: `<p><b>Too big:</b> keep only the features your objectives need. Move extras to "future enhancements" in Recommendations. Build the core first.</p>
      <p><b>Too small:</b> add something measurable and useful: reports and analytics, notifications, user roles, an evaluation with real users. Only add what you can finish.</p>
      <p>Then update the objectives and the scope so they match each other.</p>` },
  { id: 'h-behind', tab: 'help', ico: '🏃', title: 'We fell behind schedule', sum: 'Recover without panic',
    body: `<ul><li>List everything left, then mark what the <b>next deadline</b> actually needs. Do those first.</li>
      <li>Tell your adviser early, with a new realistic plan.</li>
      <li>Split work into tasks of 1–2 hours and add them in SemTrack with due dates.</li>
      <li>Short daily progress beats one all-nighter before the deadline.</li></ul>` },
  { id: 'h-nervous', tab: 'help', ico: '😰', title: 'I\'m nervous about the defense', sum: 'Calm down with preparation',
    body: `<ul><li>Most nerves come from not knowing what will be asked: practice the ${'<button class="link" data-act="cg-tab" data-v="defense">question drill</button>'}.</li>
      <li>Rehearse out loud and record yourself once.</li>
      <li>Memorise your first 2 sentences; the rest follows.</li>
      <li>Breathe slowly before you start. It's fine to pause before answering.</li>
      <li>The panel's job is to improve the project, not to fail you.</li></ul>` },
  { id: 'h-client', tab: 'help', ico: '🚪', title: 'Our client backed out', sum: 'What to do next',
    body: `<ul><li>Tell your adviser right away.</li>
      <li>Look for another client with the same problem (another office, school or business), so most of your work still fits.</li>
      <li>Keep all letters and messages with the old client as a record.</li>
      <li>Get the new client's consent in writing before continuing.</li></ul>` },
];
const CG_Q = [
  ['What problem does your project solve, and how do you know it\'s real?', 'Point to evidence: your interview with the client, records, observed numbers, and cited studies.'],
  ['Why did you choose this topic?', 'The client\'s need first, then why your group can solve it (skills, track, access).'],
  ['How is your system different from existing ones?', 'Show your comparison table and name 2–3 features the others lack.'],
  ['Who are the users and beneficiaries?', 'List each user role and what they gain. Match it to your Significance of the Study.'],
  ['Has the client agreed to this project?', 'Show the signed letter of consent or endorsement in your appendices.'],
  ['Why did you choose this development method?', 'Tie it to your situation: changing requirements and client feedback (Agile), fixed requirements (Waterfall), need to show screens early (Prototyping).'],
  ['What are the main features or modules?', 'Name each one and the specific objective it fulfils.'],
  ['How will you know your objectives are met?', 'Your evaluation: ISO 25010 questionnaire, respondents, weighted mean and interpretation, plus test results.'],
  ['Why these respondents, and why this many?', 'Explain your sampling: Slovin\'s formula, or all users (total enumeration) when there are only a few.'],
  ['Explain your ERD (or DFD).', 'Trace one real transaction from start to finish through the diagram.'],
  ['Why these technologies?', 'Fit for the problem, cost, your group\'s skills, support, and what the client can maintain.'],
  ['Can you finish this within the time?', 'Show your Gantt chart and which core features come first.'],
  ['What are your limitations?', 'Be honest and specific: what is out of scope and why (time, budget, access).'],
  ['How will you protect users\' data?', 'Authentication, hashed passwords, user roles, backups, and compliance with the Data Privacy Act of 2012 (RA 10173).'],
  ['How much will it cost?', 'Walk through your budget: hardware, hosting or domain, licenses, and development costs.'],
  ['What happens to the system after you graduate?', 'Documentation, user and admin training, turnover to the client, and who will host and maintain it.'],
  ['What if the internet or server goes down?', 'Your fallback: offline mode, local server, backups, or the manual process.'],
  ['Who did what in your group?', 'Each member states their part clearly, and shows they understand the whole project.'],
  ['Define the words in your title.', 'Prepare a one-line definition for every term in your title.'],
  ['What did you learn from the related studies?', 'Summarise the gap: what they do well, what they miss, and how your project fills it.'],
  ['Why this network topology, and why VLANs?', 'Segmentation, smaller broadcast domains, security between departments, easier management and growth.'],
  ['How did you plan your IP addressing?', 'Based on host counts per VLAN with room for growth, using VLSM. Show your addressing table.'],
  ['How will you test the network design?', 'Packet Tracer or GNS3 simulation, ping and traceroute, throughput with iperf, failover tests, each with expected vs actual results.'],
  ['If you had more time, what would you add?', 'Name 2–3 realistic future enhancements. These go in Recommendations.'],
];
const LK_SETS = {
  agree: ['Strongly Disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly Agree'],
  quality: ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'],
  accept: ['Not Acceptable', 'Fairly Acceptable', 'Acceptable', 'Very Acceptable', 'Highly Acceptable'],
  level: ['Very Low', 'Low', 'Moderate', 'High', 'Very High'],
};
const LK_RANGES = ['1.00 – 1.80', '1.81 – 2.60', '2.61 – 3.40', '3.41 – 4.20', '4.21 – 5.00'];
const lkIndex = m => { const r = Math.round(m * 100) / 100; return r <= 1.8 ? 0 : r <= 2.6 ? 1 : r <= 3.4 ? 2 : r <= 4.2 ? 3 : 4; };
const cgNum = (x, d = 4) => String(+x.toFixed(d));

const cgTextCache = {};
function cgText(t) {
  return cgTextCache[t.id] ??= [t.title, t.sum, t.body.replace(/<[^>]+>/g, ' '), ...(t.checks || [])].join(' ').toLowerCase().replace(/&[a-z]+;/g, ' ');
}
function cgTopic(t, open) {
  const ck = t.checks || [], G = S.cap.guide;
  const done = ck.filter((_, i) => G[t.id + ':' + i]).length;
  return `<details class="cg" id="cg-${t.id}" ${open ? 'open' : ''}>
    <summary><span class="ico">${t.ico}</span><span class="grow"><b>${t.title}</b><small>${t.sum}</small></span>${ck.length ? `<span class="cg-n ${done === ck.length ? 'ok' : ''}">${done}/${ck.length}</span>` : ''}<span class="chev">›</span></summary>
    <div class="cg-body">${t.citc ? `<span class="tag cg-src">📘 CITC Guidelines · ${t.citc}</span>` : ''}${t.body}
      ${ck.length ? `<div class="cg-checks"><div class="sec">Checklist</div>${ck.map((c, i) => { const on = !!G[t.id + ':' + i]; return `<button type="button" class="cg-ck ${on ? 'on' : ''}" data-act="cg-check" data-id="${t.id}" data-i="${i}"><span class="check ${on ? 'on' : ''}"></span><span>${esc(c)}</span></button>`; }).join('')}</div>` : ''}
    </div></details>`;
}
function cgDrill() {
  const i = UI.cgQ;
  if (i < 0) return `<div class="card cg-drill" id="cg-drill"><h3>Panel question drill</h3><p class="small muted">Practice answering out loud. You'll get a random question that panels often ask; answer it, then check the tip.</p><button class="btn primary" data-act="cg-q-next">Give me a question</button></div>`;
  const [q, tip] = CG_Q[i];
  return `<div class="card cg-drill" id="cg-drill"><h3>Panel question drill <span class="tiny muted">${i + 1} of ${CG_Q.length}</span></h3>
    <p class="cg-q">“${esc(q)}”</p>
    ${UI.cgShow ? `<p class="small cg-tip">💡 ${esc(tip)}</p>` : '<p class="small muted">Answer it out loud first, in under a minute.</p>'}
    <div class="two">${UI.cgShow ? '' : '<button class="btn" data-act="cg-q-show">Show tip</button>'}<button class="btn primary" data-act="cg-q-next" ${UI.cgShow ? 'style="grid-column:1/-1"' : ''}>Next question</button></div></div>`;
}
function slovinOut() {
  const { N: rawN, e: rawE } = UI.sl;
  if (!String(rawN).trim()) return '<p class="small muted">Enter the size of your population, for example all 250 students of a department who could use the system.</p>';
  const N = Number(rawN), e = Number(rawE) / 100;
  if (!Number.isInteger(N) || N < 1) return '<p class="small danger">The population should be a whole number, like 250.</p>';
  if (!(e > 0 && e < 0.5)) return '<p class="small danger">The margin of error should be between 1 and 49 percent. 5 is the usual choice.</p>';
  const den = 1 + N * e * e, raw = N / den, n = Math.ceil(raw - 1e-9);
  const n0 = (1.96 ** 2 * 0.25) / (e * e), coch = Math.ceil(n0 / (1 + (n0 - 1) / N) - 1e-9);
  return `<div class="cg-big"><b>${n}</b><span>respondents needed (of ${N})</span></div>
    <div class="mono small cg-steps">n = N ÷ (1 + N·e²)<br>n = ${N} ÷ (1 + ${N} × ${cgNum(e)}²)<br>n = ${N} ÷ ${cgNum(den)}<br>n = ${cgNum(raw, 2)} → round up → <b>${n}</b></div>
    <p class="tiny muted">Always round up. ${N <= 50 ? '<b>Small population:</b> with only a few users, most panels expect you to survey all of them (total enumeration) instead. ' : ''}If a panelist prefers Cochran's formula, at 95% confidence and ±${cgNum(e * 100, 2)}% it gives ${coch} for this population. Present the formula using the ${cgL('equations', 'CITC equation format')}.</p>`;
}
function likertOut() {
  const f = UI.lk.f.map(v => Math.max(0, Math.floor(Number(v) || 0))); // index 0 = scale 5 … index 4 = scale 1
  const total = f.reduce((a, b) => a + b, 0), set = LK_SETS[UI.lk.set] || LK_SETS.agree;
  if (!total) return '<p class="small muted">Enter how many respondents chose each answer for one questionnaire item.</p>';
  const sum = f.reduce((a, v, i) => a + v * (5 - i), 0), m = sum / total, k = lkIndex(m);
  return `<div class="cg-big"><b>${m.toFixed(2)}</b><span>weighted mean · <b>${set[k]}</b></span></div>
    <div class="mono small cg-steps">WM = Σ(f × w) ÷ N<br>= (${f.map((v, i) => `${v}×${5 - i}`).join(' + ')}) ÷ ${total}<br>= ${sum} ÷ ${total} = ${m.toFixed(2)}</div>
    <p class="small cg-tip">Sample sentence: “The respondents rated this item with a weighted mean of ${m.toFixed(2)}, interpreted as <i>${set[k]}</i>.”</p>`;
}
function meansOut() {
  const nums = (UI.lk.means.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return '<p class="small muted">Paste the weighted means of all items in a category (for example 4.35, 4.10, 3.98) to get the overall mean.</p>';
  if (nums.some(x => x < 1 || x > 5)) return '<p class="small danger">Each mean should be between 1.00 and 5.00.</p>';
  const m = nums.reduce((a, b) => a + b, 0) / nums.length, set = LK_SETS[UI.lk.set] || LK_SETS.agree;
  return `<div class="cg-big"><b>${m.toFixed(2)}</b><span>overall mean of ${plural(nums.length, 'item')} · <b>${set[lkIndex(m)]}</b></span></div>`;
}
function cgCalc() {
  const set = LK_SETS[UI.lk.set] || LK_SETS.agree;
  return `<div class="card"><h3>Sample size (Slovin's formula)</h3>
      <div class="two">
        <label class="field"><span>Population (N)</span><input data-input="cg-sl" name="N" inputmode="numeric" value="${esc(UI.sl.N)}" placeholder="e.g. 250" autocomplete="off"></label>
        <label class="field"><span>Margin of error (%)</span><input data-input="cg-sl" name="e" inputmode="decimal" value="${esc(UI.sl.e)}" placeholder="5" autocomplete="off"></label>
      </div>
      <div id="sl-out">${slovinOut()}</div></div>
    <div class="card"><h3>Likert weighted mean</h3>
      <label class="field"><span>Answer labels</span><select data-input="cg-lk" name="set">${Object.entries(LK_SETS).map(([k, v]) => `<option value="${k}" ${UI.lk.set === k ? 'selected' : ''}>${v[4]} … ${v[0]}</option>`).join('')}</select></label>
      <div class="lk-grid">${[0, 1, 2, 3, 4].map(i => `<label class="field"><span>${5 - i} · ${set[4 - i]}</span><input data-input="cg-lk" name="f${i}" inputmode="numeric" value="${esc(UI.lk.f[i])}" placeholder="0" autocomplete="off"></label>`).join('')}</div>
      <div id="lk-out">${likertOut()}</div>
      <label class="field" style="margin-top:14px"><span>Overall mean of several items (optional)</span><input data-input="cg-means" value="${esc(UI.lk.means)}" placeholder="4.35, 4.10, 3.98" autocomplete="off"></label>
      <div id="lm-out">${meansOut()}</div></div>
    <div class="card"><h3>Interpretation scale (5-point)</h3>
      <table class="cg-table" id="lk-table"><thead><tr><th>SCALE</th><th>RANGE</th><th>INTERPRETATION</th></tr></thead><tbody>
      ${[4, 3, 2, 1, 0].map(i => `<tr><td>${i + 1}</td><td class="mono">${LK_RANGES[i]}</td><td>${set[i]}</td></tr>`).join('')}</tbody></table>
      <p class="tiny muted">Ranges use equal steps of 0.80 ((5 − 1) ÷ 5), the scale most Philippine theses use. 📘 In your manuscript, title it above the table, e.g. <i>Table 3.3. Interpretation of the weighted mean.</i> (${cgL('tables', 'table rules')}).</p></div>`;
}
function viewCapGuide() {
  const q = UI.cgQuery.trim();
  return `<div class="cg-search"><input type="search" data-input="cg-search" value="${esc(UI.cgQuery)}" placeholder="Search the guide…" autocomplete="off" autocorrect="off" enterkeyhint="search" aria-label="Search the guide"></div>
    <div class="hchips cg-tabs">${CG_TABS.map(([k, l]) => `<button class="chip ${!q && UI.cgTab === k ? 'on' : ''}" data-act="cg-tab" data-v="${k}">${l}</button>`).join('')}</div>
    <div id="cg-out">${cgOut()}</div>`;
}
function cgOut() {
  const q = UI.cgQuery.trim().toLowerCase();
  if (q) {
    const words = q.split(/\s+/);
    const hits = CG.filter(t => words.every(w => cgText(t).includes(w)));
    return hits.length ? `<p class="hint intro">${plural(hits.length, 'topic')} found</p>` + hits.map(t => cgTopic(t, hits.length <= 2)).join('')
      : `<div class="card"><p class="small muted">Nothing found for “${esc(UI.cgQuery)}”. Try a shorter word, like “margin” or “objective”.</p></div>`;
  }
  const tab = UI.cgTab;
  if (tab === 'calc') return cgCalc();
  return (CG_INTRO[tab] || '') + (tab === 'defense' ? cgDrill() : '') + CG.filter(t => t.tab === tab).map(t => cgTopic(t, t.id === UI.cgOpen)).join('');
}
function cgOpen(id) {
  const t = CG.find(x => x.id === id) || CG[0];
  if (document.body.classList.contains('sheet-open')) closeSheet();
  UI.cgTab = t.tab; UI.cgQuery = ''; UI.cgOpen = t.id;
  if (UI.view === 'capguide') render(); else go('capguide');
  cgChipIntoView();
  setTimeout(() => $('#cg-' + t.id)?.scrollIntoView({ block: 'start', behavior: motionOK() ? 'smooth' : 'auto' }), 80);
}
function cgChipIntoView() { const c = $('.cg-tabs .chip.on'), row = c?.parentElement; if (row) row.scrollLeft = Math.max(0, c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2); }
// Tip for the first unfinished milestone on the Capstone page.
const CG_MS = [[/group/i, 'group'], [/title proposal|proposal of title/i, 'title'], [/title defen/i, 'titledef'], [/chapter\s*(1|i)\b|introduc/i, 'ch1'],
  [/chapter\s*(2|ii)\b|literature/i, 'ch2'], [/chapter\s*(3|iii)\b|method/i, 'ch3'], [/manuscript/i, 'fmtcheck'], [/proposal defen|final defen|defen/i, 'prep'], [/revision|approv/i, 'revisions']];
function cgNextStep() {
  const m = S.capstone.find(x => !x.done);
  if (!m) return { topic: 'overview', label: '' };
  const hit = CG_MS.find(([re]) => re.test(m.label));
  return { topic: hit ? hit[1] : 'overview', label: m.label };
}
function cgChapterTopic(c) {
  const n = c.name;
  return /chapter\s*(1|i)\b|introduc/i.test(n) ? 'ch1' : /chapter\s*(2|ii)\b|literature|\brrl\b/i.test(n) ? 'ch2' : /chapter\s*(3|iii)\b|method/i.test(n) ? 'ch3' : '';
}

const VIEWS = { capguide: viewCapGuide, class: viewClass, classinfo: viewClassInfo, tools: viewTools, resources: viewResources, home: viewHome, tasks: viewTasks, schedule: viewSchedule, progress: viewProgress, more: viewMore, notes: viewNotes, focus: viewFocus, settings: viewSettings, backup: viewBackup, about: viewAbout };

// ---------- Google Classroom sync ----------
// Read-only. Your phone talks straight to Google: sign-in happens on Google's own page, and the
// access token Google hands back (valid about 1 hour) stays on this device and is never exported.
const GC_API = 'https://classroom.googleapis.com/v1/';
const GC_SCOPES = ['classroom.courses.readonly', 'classroom.coursework.me.readonly', 'classroom.announcements.readonly']
  .map(s => 'https://www.googleapis.com/auth/' + s).join(' ');
const GC_STATE_KEY = 'semtrack-gc-state';
let gcBusy = false, gcSignedInNow = false;

const gcRedirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
const gcTokenOK = () => !!(S.gc.token && Date.now() < S.gc.tokenExp);
const gcUnmapped = () => Object.keys(S.gc.courses).filter(id => !S.gc.map[id]);
function gcAgo(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : fmtDate(new Date(ts));
}

function gcSignIn() {
  if (!S.gc.clientId) { gcSheet(); return; }
  if (!navigator.onLine) { toast('You are offline. Connect to the internet to sync.'); return; }
  const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(GC_STATE_KEY, state);
  flushSave();
  location.href = gcAuthUrl(state);
}
function gcAuthUrl(state) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: S.gc.clientId, redirect_uri: gcRedirectUri(), response_type: 'token',
    scope: GC_SCOPES, include_granted_scopes: 'true', state,
  });
  return u.toString();
}

// Google sends you back to the app with the token in the address (#access_token=…). Read it, then wipe it.
function gcHandleRedirect() {
  const h = location.hash;
  if (!/(^|[#&])(access_token|error)=/.test(h)) return null;
  const p = new URLSearchParams(h.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  const expected = localStorage.getItem(GC_STATE_KEY);
  localStorage.removeItem(GC_STATE_KEY);
  if (!expected || p.get('state') !== expected) return null; // not a sign-in we started
  if (p.get('error')) { S.gc.err = p.get('error') === 'access_denied' ? 'denied' : 'Google sign-in failed: ' + p.get('error'); return 'error'; }
  S.gc.token = p.get('access_token');
  S.gc.tokenExp = Date.now() + (+p.get('expires_in') || 3600) * 1000 - 60000;
  S.gc.err = null;
  gcSignedInNow = true;
  save();
  return 'ok';
}

async function gcGet(path, key, maxPages = 10) {
  const out = [];
  let page = '';
  for (let i = 0; i < maxPages; i++) {
    const url = GC_API + path + (path.includes('?') ? '&' : '?') + (page ? 'pageToken=' + encodeURIComponent(page) : '');
    let res;
    try { res = await fetch(url, { headers: { Authorization: 'Bearer ' + S.gc.token }, cache: 'no-store' }); }
    catch { throw { code: 'network' }; }
    if (res.status === 401) throw { code: 'auth' };
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json())?.error?.message || ''; } catch { }
      throw { code: res.status === 403 ? 'forbidden' : 'http', status: res.status, msg };
    }
    const j = await res.json();
    out.push(...(j[key] || []));
    page = j.nextPageToken;
    if (!page) break;
  }
  return out;
}

// Classroom stores due dates in UTC; dueTime fields that are 0 are left out of the reply.
function gcDue(w) {
  if (!w.dueDate) return '';
  const { year, month, day } = w.dueDate;
  if (!w.dueTime) return toLocalInput(new Date(year, month - 1, day, 23, 59));
  return toLocalInput(new Date(Date.UTC(year, month - 1, day, w.dueTime.hours || 0, w.dueTime.minutes || 0)));
}
function gcType(w) {
  const t = w.title || '';
  if (/quiz/i.test(t)) return 'Quiz';
  if (/exam|test\b/i.test(t)) return 'Exam';
  if (/project/i.test(t)) return 'Project';
  if (/activit|lab\b|laboratory|exercise/i.test(t)) return 'Activity';
  if (/read/i.test(t)) return 'Reading';
  return w.workType && w.workType !== 'ASSIGNMENT' ? 'Activity' : 'Assignment';
}
function gcGuessSubject(c) {
  const hay = `${c.name || ''} ${c.section || ''} ${c.descriptionHeading || ''}`.toUpperCase().replace(/\s+/g, '');
  return S.subjects.find(s => s.code && hay.includes(s.code.toUpperCase().replace(/\s+/g, '')))?.id || null;
}

function gcUpsert(w, courseId, sid, sub, stats) {
  const title = (w.title || 'Untitled').trim().slice(0, 140);
  const due = gcDue(w);
  const sig = `${title}|${due}`;
  const turnedIn = sub && ['TURNED_IN', 'RETURNED'].includes(sub.state);
  const doneAt = turnedIn ? (Date.parse(sub.updateTime) || Date.now()) : null;
  const t = S.tasks.find(x => x.gc?.id === w.id);
  if (!t) {
    S.tasks.push({
      id: uid(), title, subjectId: sid, type: gcType(w), priority: 'med', due,
      notes: (w.description || '').trim().slice(0, 1500), done: !!turnedIn, doneAt,
      createdAt: Date.parse(w.creationTime) || Date.now(),
      gc: { id: w.id, course: courseId, link: w.alternateLink || '', sig },
    });
    stats.added++;
    return;
  }
  // Follow changes made on Classroom, unless you've edited the title or due date yourself.
  if (t.gc.sig !== sig && `${t.title}|${t.due}` === t.gc.sig) { t.title = title; t.due = due; stats.updated++; }
  t.gc.sig = sig;
  t.gc.link = w.alternateLink || t.gc.link;
  if (turnedIn && !t.done) { t.done = true; t.doneAt = doneAt; stats.done++; }
}

async function gcSync({ manual = false } = {}) {
  if (gcBusy || !S.gc.clientId) return;
  if (!gcTokenOK()) { if (manual) gcSignIn(); return; }
  if (!navigator.onLine) { if (manual) toast('You are offline. Connect to the internet to sync.'); return; }
  gcBusy = true;
  gcRefreshUI();
  const stats = { added: 0, updated: 0, done: 0, ann: 0, newCourses: 0, failed: [] };
  try {
    const courses = await gcGet('courses?studentId=me&courseStates=ACTIVE&pageSize=100', 'courses');
    const next = {};
    courses.forEach(c => {
      next[c.id] = { name: c.name || 'Untitled class', section: c.section || '', link: c.alternateLink || '' };
      if (!(c.id in S.gc.map)) {
        const guess = gcGuessSubject(c);
        if (guess) S.gc.map[c.id] = guess;
        stats.newCourses++;
      }
    });
    S.gc.courses = next;
    const recent = Date.now() - 21 * DAY_MS;
    for (const [cid, sid] of Object.entries(S.gc.map)) {
      if (!next[cid] || sid === 'skip' || !subj(sid)) continue;
      try {
        const [work, subs, anns] = await Promise.all([
          gcGet(`courses/${cid}/courseWork?courseWorkStates=PUBLISHED&pageSize=100&orderBy=${encodeURIComponent('updateTime desc')}`, 'courseWork'),
          gcGet(`courses/${cid}/courseWork/-/studentSubmissions?userId=me&pageSize=100`, 'studentSubmissions'),
          gcGet(`courses/${cid}/announcements?announcementStates=PUBLISHED&pageSize=30&orderBy=${encodeURIComponent('updateTime desc')}`, 'announcements', 1),
        ]);
        const subBy = Object.fromEntries(subs.map(s => [s.courseWorkId, s]));
        work.forEach(w => gcUpsert(w, cid, sid, subBy[w.id], stats));
        anns.forEach(a => {
          if (S.gc.seenAnn[a.id]) return;
          S.gc.seenAnn[a.id] = 1;
          const at = Date.parse(a.creationTime) || Date.now();
          if (at < recent || !(a.text || '').trim()) return;
          S.gc.inbox.push({ id: a.id, courseId: cid, sid, text: a.text.trim().slice(0, 3000), link: a.alternateLink || '', at });
          stats.ann++;
        });
      } catch (e) {
        if (e.code === 'auth' || e.code === 'network') throw e;
        stats.failed.push(next[cid].name);
      }
    }
    S.gc.lastSync = Date.now();
    S.gc.err = stats.failed.length ? `Couldn't read ${stats.failed.join(', ')}. The others synced fine.` : null;
    save();
    if (stats.added) checkReminders(); // before the summary, so the summary toast is the one you see
    const bits = [];
    if (stats.added) bits.push(plural(stats.added, 'new task'));
    if (stats.updated) bits.push(`${stats.updated} updated`);
    if (stats.done) bits.push(`${stats.done} marked done`);
    if (stats.ann) bits.push(plural(stats.ann, 'announcement'));
    if (bits.length) toast('🏫 Classroom: ' + bits.join(', '));
    else if (manual) toast('🏫 Classroom is up to date');
    if (manual && gcUnmapped().length) setTimeout(() => { if (!sheetOpen()) gcSheet(); }, 600);
  } catch (e) {
    if (e.code === 'auth') { S.gc.token = null; S.gc.err = null; if (manual && !gcSignedInNow) { gcBusy = false; gcSignIn(); return; } }
    else if (e.code === 'network') S.gc.err = "Couldn't reach Google. Check your internet and try again.";
    else if (e.code === 'forbidden') S.gc.err = `Google refused access${e.msg ? ` ("${e.msg}")` : ''}. Make sure you signed in with the same Google account you use for Classroom, that it's on the test-user list in Google Cloud, and that you ticked every permission box. Then tap Sync now again.`;
    else S.gc.err = `Classroom sync failed${e.status ? ` (error ${e.status})` : ''}${e.msg ? ': ' + e.msg : ''}.`;
    save();
    if (manual && S.gc.err) toast('⚠️ ' + S.gc.err);
  } finally {
    gcBusy = false;
    gcSignedInNow = false;
    gcRefreshUI();
  }
}
function gcAutoSync() {
  if (S?.gc.clientId && gcTokenOK() && (!S.gc.lastSync || Date.now() - S.gc.lastSync > 10 * 60000)) gcSync();
}
function gcRefreshUI() {
  if (!$('#app').hidden && !sheetOpen() && ['tasks', 'home'].includes(UI.view)) { const y = window.scrollY; render(); window.scrollTo(0, y); }
  const box = $('#gc-body');
  if (box) box.innerHTML = gcBody();
}

function gcStatus() {
  if (gcBusy) return 'Syncing…';
  if (!S.gc.lastSync) return 'Not synced yet';
  return 'Synced ' + gcAgo(S.gc.lastSync);
}
function gcBar() {
  if (!S.gc.clientId) return '';
  const un = gcUnmapped().length;
  return `<div class="gcbar">
    <button type="button" class="grow gcbar-info" data-act="gc-open"><b>🏫 Google Classroom</b><span class="tiny ${un || S.gc.err ? 'warn' : 'muted'}">${un ? `${un === 1 ? '1 class needs' : un + ' classes need'} a subject` : S.gc.err ? 'Sync problem · tap for details' : gcStatus()}</span></button>
    <button type="button" class="btn small ${gcBusy ? '' : 'primary'}" data-act="gc-sync" ${gcBusy ? 'disabled' : ''}>${gcBusy ? '<span class="spin"></span>' : 'Sync'}</button>
  </div>`;
}

function gcBody() {
  const g = S.gc;
  const uri = gcRedirectUri();
  let h = '';
  if (g.err) h += `<div class="alert-box">${g.err === 'denied' ? 'You cancelled the Google sign-in. Tap Sync now to try again.' : esc(g.err)}</div>`;
  if (!g.clientId) {
    h += `<p class="small">Import assignments and due dates from Google Classroom as tasks, and mark them done when you turn them in. It's read-only, and your phone talks straight to Google.</p>
      <p class="hint">One-time setup: follow the steps in the guide to get a <b>Client ID</b> from Google Cloud, then paste it below.</p>`;
  } else {
    h += `<div class="gline"><span class="grow small">Status</span><span class="small ${gcTokenOK() ? 'ok' : 'muted'}">${gcTokenOK() ? 'Signed in' : 'Signed out'} · ${gcStatus()}</span></div>
      <div class="actions" style="margin-top:8px"><button type="button" class="btn primary" data-act="gc-sync" ${gcBusy ? 'disabled' : ''}>${gcBusy ? 'Syncing…' : gcTokenOK() ? '🔄 Sync now' : '🔑 Sign in with Google & sync'}</button></div>
      <p class="tiny muted">Google keeps you signed in for about an hour. After that, Sync asks you to pick your account again.</p>`;
    const ids = Object.keys(g.courses);
    h += `<div class="gperiod"><b>Your classes</b><span class="small muted">${ids.length ? 'choose a subject for each' : ''}</span></div>`;
    h += ids.length ? ids.map(id => {
      const c = g.courses[id], v = g.map[id] || '';
      return `<label class="gc-class ${v ? '' : 'need'}"><span class="grow"><b class="ellip">${esc(c.name)}</b>${c.section ? `<span class="tiny muted ellip">${esc(c.section)}</span>` : ''}</span>
        <select data-change="gc-map" data-id="${esc(id)}">
          ${v ? '' : '<option value="" selected>Choose…</option>'}
          <option value="skip" ${v === 'skip' ? 'selected' : ''}>Don't import</option>
          ${S.subjects.map(s => `<option value="${s.id}" ${v === s.id ? 'selected' : ''}>${esc(s.code)}</option>`).join('')}
        </select></label>`;
    }).join('') : '<p class="small muted">Sync once to see your classes here.</p>';
    h += `<p class="hint">Classes whose name contains a subject code (like IT322) are matched automatically. Only classes linked to a subject are imported; set old ones to “Don't import”.</p>`;
  }
  h += `<div class="gperiod"><b>Setup</b></div>
    <label class="field"><span>Client ID</span><input name="clientId" value="${esc(g.clientId)}" placeholder="1234…apps.googleusercontent.com" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
    <div class="actions"><button class="btn ${g.clientId ? '' : 'primary'}" type="submit">Save Client ID</button></div>
    <p class="small" style="margin-top:12px">Paste these into Google Cloud when creating the Client ID:</p>
    <div class="copy-row"><span class="tiny muted">Authorized JavaScript origin</span><code>${esc(location.origin)}</code><button type="button" class="btn small" data-act="gc-copy" data-v="${esc(location.origin)}">Copy</button></div>
    <div class="copy-row"><span class="tiny muted">Authorized redirect URI</span><code>${esc(uri)}</code><button type="button" class="btn small" data-act="gc-copy" data-v="${esc(uri)}">Copy</button></div>
    ${g.clientId ? `<button type="button" class="btn danger-text" data-act="gc-disconnect" style="margin-top:14px">Disconnect Google Classroom</button>` : ''}`;
  return h;
}
function gcSheet() {
  openSheet('Google Classroom', `<div id="gc-body">${gcBody()}</div>`, {
    onSubmit: d => {
      const id = (d.clientId || '').trim();
      if (id && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) { toast('That doesn’t look like a Client ID. It ends with .apps.googleusercontent.com'); return false; }
      if (id !== S.gc.clientId) { S.gc.clientId = id; S.gc.token = null; S.gc.err = null; }
      save(); toast(id ? 'Client ID saved' : 'Client ID removed');
      $('#gc-body').innerHTML = gcBody();
      return false;
    },
  });
}

function gcInboxSheet() {
  const list = [...S.gc.inbox].sort((a, b) => b.at - a.at);
  if (!list.length) { closeSheet(); return; }
  openSheet('Classroom announcements', `<p class="hint">Teachers sometimes post activities as announcements. Turn the ones with work into tasks.</p>
    ${list.map(a => `<div class="ann" style="--c:${colorOf(a.sid)}">
      <div class="row"><span class="tag">${esc(codeOf(a.sid))}</span><span class="tiny muted grow">${fmtDate(new Date(a.at))}</span></div>
      <div class="ann-text">${esc(a.text)}</div>
      <div class="btn-row"><button type="button" class="btn small primary" data-act="gc-ann-task" data-id="${esc(a.id)}">+ Add as task</button>${a.link ? `<a class="btn small" href="${esc(a.link)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}<button type="button" class="btn small" data-act="gc-ann-dismiss" data-id="${esc(a.id)}">Dismiss</button></div>
    </div>`).join('')}
    <button type="button" class="btn" data-act="gc-ann-clear" style="margin-top:6px">Dismiss all</button>`);
}

// ---------- reminders & badge ----------
async function notify(title, body) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) { await reg.showNotification(title, { body, icon: 'icons/goat-192.png', badge: 'icons/goat-192.png', tag: title + body }); return true; }
    new Notification(title, { body, icon: 'icons/goat-192.png' });
    return true;
  } catch { return false; }
}

function checkReminders() {
  if (!S) return;
  const now = Date.now();
  const leads = [[36e5, '1h'], [S.settings.remindHours * 36e5, S.settings.remindHours + 'h']];
  let changed = false;
  for (const t of S.tasks) {
    if (t.done || !t.due) continue;
    const due = parseLocal(t.due).getTime();
    if (due < now) continue;
    const idx = leads.findIndex(([ms]) => due - now <= ms);
    if (idx < 0) continue;
    const key = `${t.id}|${t.due}|${leads[idx][1]}`;
    if (S.notified[key]) continue;
    leads.slice(idx).forEach(([, label]) => { S.notified[`${t.id}|${t.due}|${label}`] = now; });
    changed = true;
    const msg = `${codeOf(t.subjectId)} · ${t.title} (${fmtDue(new Date(due))})`;
    notify('Upcoming deadline ⏰', msg).then(ok => { if (!ok) toast('⏰ ' + msg); });
  }
  const capLeads = [[2 * 36e5, '2h'], [DAY_MS, '1d'], [7 * DAY_MS, '7d']];
  for (const x of S.cap.dates) {
    if (!x.date) continue;
    const at = parseLocal(x.date).getTime();
    if (at < now) continue;
    const idx = capLeads.findIndex(([ms]) => at - now <= ms);
    if (idx < 0 || S.notified[`cap|${x.id}|${x.date}|${capLeads[idx][1]}`]) continue;
    capLeads.slice(idx).forEach(([, l]) => { S.notified[`cap|${x.id}|${x.date}|${l}`] = now; });
    changed = true;
    const days = dayDiff(new Date(at), new Date());
    const msg = `${x.label} ${days <= 0 ? 'today at ' + fmtClock(new Date(at)) : days === 1 ? 'tomorrow' : 'in ' + days + ' days'}`;
    notify('Capstone 🎓', msg).then(ok => { if (!ok) toast('🎓 ' + msg); });
  }
  for (const [k, ts] of Object.entries(S.notified)) if (now - ts > 30 * DAY_MS) { delete S.notified[k]; changed = true; }
  if (changed) save();
  updateBadge();
}

function updateBadge() {
  if (!('setAppBadge' in navigator) || !S) return;
  const now = new Date();
  const n = S.tasks.filter(t => !t.done && t.due && (parseLocal(t.due) < now || dayDiff(parseLocal(t.due), now) === 0)).length;
  (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}

// ---------- theme ----------
const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = S.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && darkMQ.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#000000' : '#f2f2f7');
}
darkMQ.addEventListener?.('change', () => S && applyTheme());

// ---------- actions (event delegation) ----------
const ACT = {
  go: el => go(el.dataset.go),
  back: () => {
    const v = UI.view;
    const to = backTarget();
    if (to === 'schedule') UI.schedMode = 'classes';
    UI.backTo = to === 'class' ? 'schedule' : null;
    UI.navDir = 'pop';
    go(to, false);
  },
  fab: () => (sheetOrigin = { t: Date.now() }, { class: () => (UI.classTab === 'grades' ? gradeForm(UI.classId) : taskForm(null, { subjectId: UI.classId })), home: taskForm, tasks: taskForm, schedule: () => (UI.schedMode === 'attend' ? attendanceForm() : classForm()), notes: noteForm, progress: gradeForm })[UI.view]?.(),
  'close-sheet': closeSheet,

  'toggle-task': el => {
    const t = task(el.dataset.id);
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? Date.now() : null;
    syncRevFromTask(t);
    save();
    if (!t.done) { render(); return; }
    const allDone = !S.tasks.some(x => !x.done);
    toast(allDone ? 'All tasks done! 🎉' : 'Nice! Task completed ✓');
    if (!motionOK()) { render(); return; }
    el.classList.add('on', 'pop');
    el.closest('.item')?.classList.add('completing');
    burst(el, colorOf(t.subjectId));
    if (allDone) confetti();
    setTimeout(() => { if (!sheetOpen()) render(); }, 520);
  },
  'edit-task': el => { const t = task(el.dataset.id); if (t) taskForm(t); },
  'gc-open': () => gcSheet(),
  'gc-sync': () => gcSync({ manual: true }),
  'gc-copy': async el => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { prompt('Copy this:', el.dataset.v); } },
  'gc-disconnect': () => {
    if (!confirm('Disconnect Google Classroom? Tasks already imported stay. To fully revoke access, also remove SemTrack at myaccount.google.com → Security → Third-party connections.')) return;
    S.gc = { ...defaultState().gc, seenAnn: S.gc.seenAnn };
    save(); closeSheet(); render(); toast('Google Classroom disconnected');
  },
  'gc-inbox': () => gcInboxSheet(),
  'gc-ann-dismiss': el => { S.gc.inbox = S.gc.inbox.filter(a => a.id !== el.dataset.id); save(); render(); if (S.gc.inbox.length) gcInboxSheet(); else closeSheet(); },
  'gc-ann-clear': () => { S.gc.inbox = []; save(); closeSheet(); render(); toast('Announcements dismissed'); },
  'gc-ann-task': el => {
    const a = S.gc.inbox.find(x => x.id === el.dataset.id);
    if (!a) return;
    const first = a.text.split(/\n/).map(x => x.trim()).find(Boolean) || 'Classroom task';
    const draft = { title: first.length > 80 ? first.slice(0, 77) + '…' : first, subjectId: a.sid, notes: a.text.slice(0, 1500), gc: { ann: a.id, link: a.link } };
    closeSheet(); setTimeout(() => taskForm(null, draft), 280);
  },
  'del-task': el => {
    if (!confirm('Delete this task?')) return;
    S.tasks = S.tasks.filter(t => t.id !== el.dataset.id);
    save(); closeSheet(); render(); toast('Task deleted');
  },
  'ics-task': el => {
    const t = task(el.dataset.id);
    if (!t?.due) return;
    shareOrDownload(`${codeOf(t.subjectId)}-${t.title}`.replace(/[^\w-]+/g, '_').slice(0, 50) + '.ics', icsFor(t), 'text/calendar', false);
  },
  'task-filter': el => { UI.taskFilter = el.dataset.v; render({ anim: true }); },
  'task-subj': el => { UI.taskSubject = el.dataset.v; render({ anim: true }); },
  'subj-tasks': el => { UI.taskSubject = el.dataset.id; UI.taskFilter = 'pending'; go('tasks'); },

  'task-done-open': el => { UI.taskFilter = 'done'; go('tasks'); },
  'prog-open': el => { UI.progTab = el?.dataset?.v || 'grades'; go('progress'); },
  'class-open': el => { UI.classId = el.dataset.id; UI.classTab = 'stream'; UI.classAllDone = false; go('class'); },
  'class-tab': el => { UI.classTab = el.dataset.v; render({ anim: true }); },
  'cl-ann-dismiss': el => { S.gc.inbox = S.gc.inbox.filter(a => a.id !== el.dataset.id); save(); render(); },
  'cl-note': el => { UI.notesSubject = el.dataset.id; noteForm(); },
  'cl-done-all': () => { UI.classAllDone = !UI.classAllDone; render(); },
  'sched-open': el => { UI.schedMode = el.dataset.v; go('schedule'); },
  'sched-mode': el => { UI.schedMode = el.dataset.v; render({ anim: true }); },
  'att-open': () => { UI.schedMode = 'attend'; go('schedule'); },
  'att-add': el => { const go2 = () => attendanceForm(el.dataset.id, el.dataset.type); if (sheetOpen()) { closeSheet(); setTimeout(go2, 280); } else go2(); },
  'att-detail': el => attendanceDetail(el.dataset.id),
  'att-del': el => {
    const r = S.attendance.find(x => x.id === el.dataset.id);
    if (!r || !confirm(`Delete this ${ATT_TYPES[r.type].toLowerCase()} record?`)) return;
    S.attendance = S.attendance.filter(x => x.id !== r.id);
    save(); render(); attendanceDetail(r.subjectId);
  },
  'edit-class': el => { const c = S.classes.find(x => x.id === el.dataset.id); if (c) classForm(c); },
  'del-class': el => {
    if (!confirm('Delete this class?')) return;
    S.classes = S.classes.filter(c => c.id !== el.dataset.id);
    save(); closeSheet(); render();
  },

  'prog-tab': el => { UI.progTab = el.dataset.v; render({ anim: true }); },
  'cap-open': el => { UI.progTab = 'capstone'; UI.capTab = el?.dataset?.v || 'overview'; go('progress'); },
  'cap-tab': el => { UI.capTab = el.dataset.v; render({ anim: true }); window.scrollTo(0, 0); },
  'grade-detail': el => gradeDetail(el.dataset.id),
  'target-open': el => { const id = el.dataset.id; if (sheetOpen()) { closeSheet(); setTimeout(() => targetCalc(id), 280); } else targetCalc(id); },
  'target-pick': el => {
    const sid = el.dataset.id;
    S.targets = S.targets || {};
    S.targets[sid] = el.dataset.v;
    save();
    const body = $('#tc-body');
    if (body) { body.innerHTML = targetBody(sid); whatIfUpdate(sid, body); }
    if (UI.view === 'progress') { const y = window.scrollY; render(); window.scrollTo(0, y); }
  },
  'add-grade': el => { closeSheet(); setTimeout(() => gradeForm(el.dataset.id), 280); },
  'edit-weights': el => { closeSheet(); setTimeout(() => weightsForm(el.dataset.id), 280); },
  'del-grade': el => {
    const g = S.grades.find(x => x.id === el.dataset.id);
    if (!g || !confirm(`Delete "${g.label}"?`)) return;
    S.grades = S.grades.filter(x => x.id !== g.id);
    save(); render(); gradeDetail(g.subjectId);
  },
  'ms-toggle': el => {
    const m = S.capstone.find(x => x.id === el.dataset.id);
    m.done = !m.done; m.doneAt = m.done ? Date.now() : null;
    save();
    if (!m.done || !motionOK()) { render(); if (m.done) toast('Milestone reached! 🎯'); return; }
    const allDone = S.capstone.every(x => x.done);
    toast(allDone ? 'Capstone milestones complete! 🎓' : 'Milestone reached! 🎯');
    el.classList.add('on', 'pop');
    el.closest('.ms')?.classList.add('completing');
    burst(el, capstoneSubject()?.color || '#4f46e5');
    if (allDone) confetti();
    setTimeout(render, 520);
  },
  'cap-info': () => capInfoForm(),
  'cap-date-add': () => capDateForm(),
  'cap-date': el => { const x = S.cap.dates.find(d => d.id === el.dataset.id); if (x) capDateForm(x); },
  'cap-date-del': el => {
    const x = S.cap.dates.find(d => d.id === el.dataset.id);
    if (!x || !confirm(`Delete "${x.label}"?`)) return;
    S.cap.dates = S.cap.dates.filter(d => d.id !== x.id);
    save(); closeSheet(); render();
  },
  'cap-date-ics': el => {
    const x = S.cap.dates.find(d => d.id === el.dataset.id);
    if (!x?.date) return;
    const t = { id: 'cap-' + x.id, due: x.date, title: x.label, type: 'Capstone' + (x.place ? ' · ' + x.place : ''), notes: S.cap.title, subjectId: capstoneSubject()?.id, alarm1: 'Tomorrow', alarm2: 'In 1 hour', mins: 60 };
    shareOrDownload(x.label.replace(/[^\w-]+/g, '_').slice(0, 50) + '.ics', icsFor(t), 'text/calendar', false);
  },
  'ch-done': el => { el.closest('form')?.requestSubmit(); closeSheet(); },
  'ch-open': el => { const c = capChapter(el.dataset.id); if (c) chapterSheet(c); },
  'ch-status': el => {
    const c = capChapter(el.dataset.id);
    if (!c || c.status === el.dataset.v) return;
    c.status = el.dataset.v; c.updatedAt = Date.now();
    c.sentAt = c.status === 'review' ? Date.now() : c.sentAt;
    save(); render(); refreshChapter(c);
    if (c.status === 'approved') {
      const allOk = S.cap.chapters.every(x => x.status === 'approved');
      toast(allOk ? 'All chapters approved! 🎓' : `${c.name.split(/\s+[–-]\s+/)[0]} approved! 🎉`);
      if (motionOK()) { const b = $(`#sheet [data-act="ch-status"][data-v="approved"]`); if (b) burst(b, capstoneSubject()?.color || '#4f46e5'); if (allOk) confetti(); }
    }
  },
  'ch-del': el => {
    const c = capChapter(el.dataset.id);
    if (!c || !confirm(`Delete "${c.name}" and its revision notes?`)) return;
    S.cap.chapters = S.cap.chapters.filter(x => x.id !== c.id);
    S.cap.consults.forEach(x => { if (x.chapterId === c.id) x.chapterId = ''; });
    save(); closeSheet(); render();
  },
  'rev-toggle': el => {
    const c = capChapter(el.dataset.ch), r = c?.revs.find(x => x.id === el.dataset.id);
    if (!r) return;
    r.done = !r.done; r.doneAt = r.done ? Date.now() : null; c.updatedAt = Date.now();
    const t = r.taskId && task(r.taskId);
    if (t && t.done !== r.done) { t.done = r.done; t.doneAt = r.doneAt; }
    save();
    if (r.done && motionOK()) { el.classList.add('on', 'pop'); burst(el, capstoneSubject()?.color || '#4f46e5'); setTimeout(() => { render(); refreshChapter(c); }, 450); }
    else { render(); refreshChapter(c); }
    if (r.done && !openRevs(c)) toast('All revisions fixed ✓');
  },
  'rev-del': el => {
    const c = capChapter(el.dataset.ch);
    if (!c || !confirm('Delete this revision note?')) return;
    c.revs = c.revs.filter(x => x.id !== el.dataset.id);
    save(); render(); refreshChapter(c);
  },
  'cons-add': () => consultForm(),
  'cons-open': el => { const c = S.cap.consults.find(x => x.id === el.dataset.id); if (c) consultForm(c); },
  'cons-task': el => {
    const t = task(el.dataset.id);
    if (!t) return;
    t.done = !t.done; t.doneAt = t.done ? Date.now() : null;
    syncRevFromTask(t);
    el.classList.toggle('on', t.done);
    el.closest('.rev')?.classList.toggle('done', t.done);
    const meta = el.closest('.rev')?.querySelector('.tiny');
    if (meta) meta.textContent = t.done ? '✓ Done' : t.due ? fmtDue(parseLocal(t.due)) : 'No due date';
    if (t.done && motionOK()) { el.classList.add('pop'); burst(el, colorOf(t.subjectId)); }
    save(); render();
  },
  'cons-del': el => {
    const c = S.cap.consults.find(x => x.id === el.dataset.id);
    if (!c || !confirm('Delete this consultation? Its tasks stay in your task list.')) return;
    S.cap.consults = S.cap.consults.filter(x => x.id !== c.id);
    save(); closeSheet(); render();
  },
  'ci-edit': el => { const s = subj(el.dataset.id); if (s) classInfoForm(s); },
  'ci-notes': el => { UI.notesSubject = el.dataset.id; go('notes'); },
  'ci-res': el => { UI.resSubject = el.dataset.id; go('resources'); },
  'cg-open': el => cgOpen(el.dataset.id),
  'cg-tab': el => { if (document.body.classList.contains('sheet-open')) closeSheet(); UI.cgTab = el.dataset.v; UI.cgQuery = ''; UI.cgOpen = ''; if (UI.view === 'capguide') { render({ anim: true }); window.scrollTo(0, 0); } else go('capguide'); cgChipIntoView(); },
  'cg-check': el => {
    const k = el.dataset.id + ':' + el.dataset.i, on = !S.cap.guide[k];
    if (on) S.cap.guide[k] = 1; else delete S.cap.guide[k];
    save();
    el.classList.toggle('on', on);
    const box = el.querySelector('.check'); box.classList.toggle('on', on);
    if (on && motionOK()) { box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop'); }
    const t = CG.find(x => x.id === el.dataset.id), n = el.closest('details')?.querySelector('.cg-n');
    if (t && n) { const d = t.checks.filter((_, i) => S.cap.guide[t.id + ':' + i]).length; n.textContent = `${d}/${t.checks.length}`; n.classList.toggle('ok', d === t.checks.length); if (d === t.checks.length && on) toast('Checklist complete 🎉'); }
  },
  'cg-q-next': () => { let i; do { i = Math.floor(Math.random() * CG_Q.length); } while (CG_Q.length > 1 && i === UI.cgQ); UI.cgQ = i; UI.cgShow = false; const d = $('#cg-drill'); if (d) d.outerHTML = cgDrill(); },
  'cg-q-show': () => { UI.cgShow = true; const d = $('#cg-drill'); if (d) d.outerHTML = cgDrill(); },
  'tool-tab': el => { UI.toolTab = el.dataset.v; render({ anim: true }); },
  'sn-prefix': el => {
    const ipPart = (UI.snInput.trim().split(/[\/ ,]/)[0] || '192.168.1.0');
    UI.snInput = `${ipPart}/${el.dataset.v}`;
    const inp = $('[data-input="subnet"]'); if (inp) inp.value = UI.snInput;
    $('#sn-out').innerHTML = subnetOut(UI.snInput);
  },
  'quiz-next': () => { UI.quiz = null; render(); $('[data-form="quiz"] input')?.focus(); },
  'quiz-skip': () => {
    const q = UI.quiz; if (!q || q.given != null) return;
    q.given = ''; q.ok = false; S.quiz.total++; S.quiz.streak = 0; save(); render();
  },
  'quiz-reset': () => { if (!confirm('Reset your practice score?')) return; S.quiz = { right: 0, total: 0, streak: 0, best: 0 }; save(); render(); },
  'fc-topic': el => { UI.fcTopic = el.dataset.v; UI.fc = null; render({ anim: true }); },
  'fc-start': () => { fcStart(false); render({ anim: true }); },
  'fc-practice': () => { fcStart(true); render({ anim: true }); },
  'fc-flip': () => { if (UI.fc) { UI.fc.flipped = true; render(); } },
  'fc-grade': el => {
    fcGrade(el.dataset.v === '1');
    const F = UI.fc;
    if (F.i >= F.queue.length) { toast(F.missed ? 'Round done' : 'Perfect round! 🎉'); if (!F.missed && motionOK()) confetti(); render({ anim: true }); }
    else render();
  },
  'fc-stop': () => { UI.fc = null; render({ anim: true }); },
  'fc-add': () => fcForm(),
  'fc-edit': el => { const c = S.fc.mine.find(x => x.id === el.dataset.id); if (c) fcForm(c); },
  'fc-del': el => {
    if (!confirm('Delete this card?')) return;
    S.fc.mine = S.fc.mine.filter(x => x.id !== el.dataset.id); delete S.fc.prog[el.dataset.id];
    save(); closeSheet(); render();
  },
  'fc-reset': () => { if (!confirm('Reset all flashcard progress? Your own cards stay.')) return; S.fc.prog = {}; UI.fc = null; save(); render(); },
  'ms-del': el => {
    const m = S.capstone.find(x => x.id === el.dataset.id);
    if (!m || !confirm(`Remove milestone "${m.label}"?`)) return;
    S.capstone = S.capstone.filter(x => x.id !== m.id);
    save(); render();
  },

  'note-subj': el => { UI.notesSubject = el.dataset.v; render({ anim: true }); },
  'res-subj': el => { UI.resSubject = el.dataset.v; render({ anim: true }); },
  'res-add': el => linkForm(el.dataset.id),
  'res-del': el => { if (!confirm('Remove this link?')) return; S.links = S.links.filter(l => l.id !== el.dataset.id); save(); render(); },
  'edit-note': el => { const n = S.notes.find(x => x.id === el.dataset.id); if (n) noteForm(n); },
  'del-note': el => {
    if (!confirm('Delete this note and its photos?')) return;
    S.notes = S.notes.filter(n => n.id !== el.dataset.id);
    save(); closeSheet(); render();
  },

  'timer-mode': el => {
    const T = ensureTimer();
    if (T.running && !confirm('Stop the current timer?')) return;
    T.mode = el.dataset.v; T.running = false; T.dur = T.left = timerDur(T.mode);
    save(); render();
  },
  'timer-start': () => {
    const T = ensureTimer();
    if (T.left <= 0) T.left = T.dur;
    T.endAt = Date.now() + T.left; T.running = true;
    save(); render();
  },
  'timer-pause': () => {
    const T = ensureTimer();
    T.left = Math.max(0, T.endAt - Date.now()); T.running = false;
    document.title = 'SemTrack';
    save(); render();
  },
  'timer-reset': () => {
    const T = ensureTimer();
    T.running = false; T.dur = T.left = timerDur(T.mode);
    document.title = 'SemTrack';
    save(); render();
  },
  'timer-log': () => {
    const T = ensureTimer();
    const mins = Math.floor((T.dur - timerLeft()) / 60000);
    if (mins >= 1) { S.sessions.push({ id: uid(), subjectId: T.subjectId, minutes: mins, at: Date.now() }); toast(`${mins} min logged`); }
    T.running = false; T.dur = T.left = timerDur(T.mode);
    document.title = 'SemTrack';
    save(); render();
  },

  'notif-on': async () => {
    if (!('Notification' in window)) { toast('Open SemTrack from your Home Screen first'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notifications are on' : 'Notifications were not allowed');
    render();
  },
  'edit-subject': el => { const s = subj(el.dataset.id); if (s) subjectForm(s); },
  'add-subject': () => subjectForm(),
  'del-subject': el => {
    const s = subj(el.dataset.id);
    if (!s) return;
    const n = S.tasks.filter(t => t.subjectId === s.id).length + S.classes.filter(c => c.subjectId === s.id).length + S.notes.filter(x => x.subjectId === s.id).length + S.grades.filter(g => g.subjectId === s.id).length;
    if (!confirm(`Delete ${s.code}?${n ? ` This also deletes its ${n} tasks, classes, notes and scores.` : ''}`)) return;
    const keep = x => x.subjectId !== s.id;
    S.subjects = S.subjects.filter(x => x.id !== s.id);
    S.tasks = S.tasks.filter(keep); S.classes = S.classes.filter(keep); S.notes = S.notes.filter(keep);
    S.grades = S.grades.filter(keep); S.sessions = S.sessions.filter(keep); S.attendance = S.attendance.filter(keep);
    delete S.components[s.id];
    if (S.formula) delete S.formula[s.id];
    if (S.targets) delete S.targets[s.id];
    S.links = (S.links || []).filter(keep);
    if (UI.taskSubject === s.id) UI.taskSubject = '';
    if (UI.notesSubject === s.id) UI.notesSubject = '';
    if (S.timer?.subjectId === s.id) S.timer.subjectId = S.subjects[0]?.id || '';
    save(); closeSheet(); render();
  },
  'pin-set': pinForm,
  'pin-remove': () => {
    if (!confirm('Turn off the PIN lock?')) return;
    S.settings.pinHash = S.settings.pinSalt = null;
    save(); render(); toast('PIN lock is off');
  },
  'reset-all': async () => {
    if (!confirm('Erase ALL SemTrack data on this device?')) return;
    if (!confirm('Are you sure? This cannot be undone unless you have a backup file.')) return;
    S = defaultState();
    await DB.set('state', S);
    location.reload();
  },

  export: async () => {
    const copy = JSON.parse(JSON.stringify(S));
    copy.settings.pinHash = copy.settings.pinSalt = null;
    copy.timer = null;
    if (copy.gc) { copy.gc.token = null; copy.gc.tokenExp = 0; }
    const ok = await shareOrDownload(`semtrack-backup-${dayKey(new Date())}.json`, JSON.stringify({ app: 'SemTrack', version: 1, exportedAt: new Date().toISOString(), state: copy }), 'application/json', true);
    if (ok) { S.settings.lastBackup = Date.now(); save(); render(); toast('Backup exported'); }
  },
  import: () => $('#import-file').click(),
};

const FORMS = {
  settings: d => {
    const periods = d.periods.split(',').map(s => s.trim()).filter(Boolean);
    const weights = d.periodWeights.split(',').map(s => s.trim()).filter(Boolean).map(Number);
    if (!periods.length) return toast('Add at least one grading period');
    if (new Set(periods.map(p => p.toLowerCase())).size !== periods.length) return toast('Period names must be different');
    if (weights.length !== periods.length || weights.some(w => isNaN(w) || w < 0)) return toast(`Enter ${periods.length} weights, one for each period`);
    const old = S.settings.periods;
    if (old.length === periods.length) old.forEach((p, i) => { if (p !== periods[i]) S.grades.forEach(g => { if (g.period === p) g.period = periods[i]; }); });
    Object.assign(S.settings, {
      theme: d.theme, scale: d.scale, periods, periodWeights: weights, prescribedUnits: Math.max(0, +d.prescribedUnits || 0),
      focusMin: Math.max(1, Math.round(+d.focusMin)), breakMin: Math.max(1, Math.round(+d.breakMin)),
      remindHours: Math.max(2, Math.round(+d.remindHours)),
      semWeeks: Math.max(1, Math.round(+d.semWeeks)), countExcused: d.countExcused === 'yes',
      semStart: /^\d{4}-\d{2}-\d{2}$/.test(d.semStart || '') ? d.semStart : null,
    });
    if (S.timer && !S.timer.running) { S.timer.dur = S.timer.left = timerDur(S.timer.mode); }
    applyTheme(); save(); render(); toast('Settings saved');
  },
  'add-ch': d => {
    const name = d.name.trim();
    if (!name) return;
    S.cap.chapters.push({ id: uid(), name, status: 'todo', revs: [], sentAt: null, updatedAt: null });
    save(); render();
  },
  quiz: d => {
    const q = UI.quiz; if (!q || q.given != null) return;
    q.given = d.a.trim(); q.ok = quizCorrect(q, d.a);
    const Z = S.quiz; Z.total++;
    if (q.ok) { Z.right++; Z.streak++; Z.best = Math.max(Z.best, Z.streak); } else Z.streak = 0;
    save(); render();
    if (q.ok && motionOK()) { const r = $('.quiz-res'); if (r) burst(r, '#059669'); if (Z.streak && Z.streak % 10 === 0) { confetti(); toast(`${Z.streak} in a row! 🔥`); } }
  },
  'add-ms': (d, f) => {
    const label = d.label.trim();
    if (!label) return;
    S.capstone.push({ id: uid(), label, done: false, doneAt: null });
    save(); render();
  },
};

const CHG = {
  'timer-subj': el => { ensureTimer().subjectId = el.value; save(); render(); },
  'gc-map': el => {
    if (el.value) S.gc.map[el.dataset.id] = el.value; else delete S.gc.map[el.dataset.id];
    save();
    el.closest('.gc-class')?.classList.toggle('need', !el.value);
    el.querySelector('option[value=""]')?.remove();
    toast(el.value === 'skip' ? 'This class won’t be imported' : `Linked to ${codeOf(el.value)} · tap Sync now to import`);
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(el, e); }
});
document.addEventListener('submit', e => {
  const k = e.target.dataset?.form;
  if (k && FORMS[k]) { e.preventDefault(); FORMS[k](Object.fromEntries(new FormData(e.target)), e.target); }
});
const INP = {
  subnet: el => { UI.snInput = el.value; const o = $('#sn-out'); if (o) o.innerHTML = subnetOut(el.value); },
  'cg-search': el => {
    UI.cgQuery = el.value; const o = $('#cg-out'); if (o) o.innerHTML = cgOut();
    $$('.cg-tabs .chip').forEach(b => b.classList.toggle('on', !UI.cgQuery.trim() && b.dataset.v === UI.cgTab));
  },
  'cg-sl': el => { UI.sl[el.name] = el.value; const o = $('#sl-out'); if (o) o.innerHTML = slovinOut(); },
  'cg-lk': el => {
    if (el.name === 'set') { UI.lk.set = el.value; render(); return; } // labels change everywhere on the card
    UI.lk.f[+el.name.slice(1)] = el.value; const o = $('#lk-out'); if (o) o.innerHTML = likertOut();
  },
  'cg-means': el => { UI.lk.means = el.value; const o = $('#lm-out'); if (o) o.innerHTML = meansOut(); },
};
document.addEventListener('input', e => {
  const k = e.target.dataset?.input;
  if (k && INP[k]) INP[k](e.target);
});
document.addEventListener('toggle', e => { if (e.target.id === 'ms-card') UI.msOpen = e.target.open; }, true);
document.addEventListener('change', e => {
  const k = e.target.dataset?.change;
  if (k && CHG[k]) CHG[k](e.target);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#photo').hidden) { $('#photo').hidden = true; return; }
    if (sheetOpen()) closeSheet();
  }
});

$('#import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    const st = obj?.state;
    if (obj?.app !== 'SemTrack' || !st || !Array.isArray(st.subjects) || !Array.isArray(st.tasks)) throw new Error('bad');
    const when = obj.exportedAt ? new Date(obj.exportedAt).toLocaleString() : 'unknown date';
    if (!confirm(`Restore backup from ${when}? This replaces all data currently on this device.`)) return;
    const { pinHash, pinSalt } = S.settings;
    const { token, tokenExp } = S.gc;
    S = migrate(st);
    S.settings.pinHash = pinHash; S.settings.pinSalt = pinSalt;
    S.gc.token = token; S.gc.tokenExp = tokenExp;
    flushSave(); applyTheme(); go('home'); toast('Backup restored');
  } catch { toast('That file is not a SemTrack backup'); }
});

// ---------- lock screen ----------
function showLock() {
  closeSheet();
  $('#app').hidden = true;
  $('#lock').hidden = false;
  $('#pin-input').value = '';
  $('#lock-msg').textContent = '';
  setTimeout(() => $('#pin-input').focus(), 150);
}
$('#lock-form').addEventListener('submit', async e => {
  e.preventDefault();
  const h = await hashPin($('#pin-input').value, S.settings.pinSalt);
  if (h === S.settings.pinHash) { start(); return; }
  $('#lock-msg').textContent = 'Wrong PIN. Try again.';
  const b = $('.lock-box');
  b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
  $('#pin-input').value = '';
});
$('#forgot-pin').addEventListener('click', async () => {
  if (!confirm('A forgotten PIN cannot be recovered. Erase ALL data on this device and start over?')) return;
  if (!confirm('Are you sure? You can restore later from a backup file if you have one.')) return;
  await DB.set('state', defaultState());
  location.reload();
});

// ---------- app updates ----------
// iPhone keeps Home Screen apps paused instead of closing them, so check for a new
// version every time the app comes back to the screen, and switch to it automatically.
let swReg = null, updateReady = false;
// ---------- splash screen ----------
// Shows the animated Capricorn logo on launch, then fades into the app (or the PIN screen).
const SPLASH_MIN = motionOK() ? 1700 : 900; // long enough for the goat to assemble and the cap to land
function hideSplash() {
  const el = $('#splash');
  if (!el || el.classList.contains('hide')) return;
  const wait = Math.max(0, SPLASH_MIN - performance.now());
  setTimeout(() => {
    el.classList.add('hide');
    if (!$('#app').hidden && motionOK()) animateView(); // play the card entrance as the splash lifts
    setTimeout(() => el.remove(), 600);
  }, wait);
}

function setupUpdates() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  let hasController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(r => { swReg = r; r.update().catch(() => {}); })
    .catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hasController) { hasController = true; return; } // first install, nothing to refresh
    updateReady = true;
    applyUpdate();
  });
}
function applyUpdate() {
  if (!updateReady) return;
  if (document.body.classList.contains('sheet-open')) return; // don't interrupt a form; it runs again when the form closes
  flushSave();
  setTimeout(() => location.reload(), 150);
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!S) return;
  if (document.hidden) { hiddenAt = Date.now(); flushSave(); return; }
  swReg?.update().catch(() => {});
  if (updateReady) { applyUpdate(); return; }
  if (S.settings.pinHash && hiddenAt && Date.now() - hiddenAt > 60000) { showLock(); return; }
  if (!$('#app').hidden && !sheetOpen()) render();
  tick(); checkReminders(); gcAutoSync();
});
window.addEventListener('pagehide', flushSave);

// ---------- start ----------
let started = false;
function start() {
  $('#lock').hidden = true;
  $('#app').hidden = false;
  render({ anim: true });
  checkReminders();
  if (!started) {
    started = true;
    setInterval(tick, 1000);
    setInterval(() => {
      checkReminders();
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (!document.hidden && !sheetOpen() && !typing && ['home', 'tasks', 'schedule'].includes(UI.view) && !$('#app').hidden) render();
    }, 60000);
  }
}

async function boot() {
  try { S = await DB.get('state'); } catch (e) { console.error(e); }
  if (!S) { S = defaultState(); try { await DB.set('state', S); } catch (e) { console.error(e); } }
  migrate(S);
  applyTheme();
  setupUpdates();
  navigator.storage?.persist?.().catch(() => {});
  const gcReturn = gcHandleRedirect();
  if (S.settings.pinHash) showLock(); else start();
  hideSplash();
  if (gcReturn === 'ok') { UI.view = 'tasks'; if (!$('#app').hidden) render(); gcSync({ manual: true }); }
  else if (gcReturn === 'error') setTimeout(() => { if (!$('#app').hidden) gcSheet(); }, 1200);
  else gcAutoSync();
}
// Safety net: never leave the splash up if something goes wrong while loading.
setTimeout(() => $('#splash')?.remove(), 5000);
boot();
