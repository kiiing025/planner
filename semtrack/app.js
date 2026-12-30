'use strict';
/* SemTrack — offline school planner.
   Privacy: everything you enter is stored in this browser's IndexedDB on this device only.
   The page's Content-Security-Policy blocks requests to any other website. */

const APP_VERSION = '1.0.0';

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
      title: '', adviser: '', members: '', dates: [], consults: [],
      chapters: ['Chapter 1 – Introduction', 'Chapter 2 – Review of Related Literature', 'Chapter 3 – Methodology']
        .map(name => ({ id: uid(), name, status: 'todo', revs: [], sentAt: null, updatedAt: null })),
    },
    notified: {}, timer: null, formula: {}, targets: {},
    gc: { clientId: '', token: null, tokenExp: 0, map: {}, courses: {}, lastSync: null, inbox: [], seenAnn: {}, err: null },
    settings: {
      theme: 'auto', scale: 'ph', passing: 75,
      // USTP grades at mid-term and end of term; final grade = 1/3 midterm + 2/3 final by default (Handbook Ch. 14)
      periods: ['Midterm', 'Final'], periodWeights: [33.33, 66.67],
      focusMin: 25, breakMin: 5, remindHours: 24, semWeeks: 18, countExcused: false,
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

const UI = { view: 'home', taskFilter: 'pending', taskSubject: '', schedMode: 'classes', classId: '', classTab: 'stream', classAllDone: false, backTo: null, progTab: 'grades', notesSubject: '', resSubject: '', capAllConsults: false, toolTab: 'subnet', snInput: '192.168.10.77/26', quiz: null, fc: null, fcTopic: '' };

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
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
}
function closeSheet() {
  const root = $('#sheet');
  root.classList.remove('open');
  document.body.classList.remove('sheet-open');
  clearTimeout(sheetClearTimer);
  sheetClearTimer = setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 280);
  if (updateReady) setTimeout(applyUpdate, 320);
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
const TITLES = { class: 'Class', classinfo: 'Class info', tools: 'Networking tools', resources: 'Study resources', home: 'Today', tasks: 'Tasks', schedule: 'Classes', progress: 'Progress', more: 'More', notes: 'Notes', focus: 'Focus', settings: 'Settings', backup: 'Backup', about: 'Privacy' };
const SUBPAGES = ['class', 'notes', 'classinfo', 'tools', 'focus', 'resources', 'settings', 'backup', 'about'];

// ---------- motion ----------
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const motionOK = () => !reduceMotion.matches;
function animateView() {
  const v = $('#view');
  [...v.children].forEach((el, i) => el.style.setProperty('--i', Math.min(i, 12)));
  v.classList.remove('enter'); void v.offsetWidth;
  v.classList.add('enter');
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

function render(opts = {}) {
  const v = UI.view;
  $('#view').classList.remove('enter');
  $('#title').textContent = v === 'class' ? (subj(UI.classId)?.code || 'Class') : TITLES[v];
  $('#subtitle').textContent = v === 'home'
    ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : '';
  $('#subtitle').hidden = v !== 'home';
  $('#back').hidden = !SUBPAGES.includes(v);
  $('#view').innerHTML = VIEWS[v]();
  if (opts.anim && motionOK()) animateView();
  const tab = v === 'class' ? 'schedule' : SUBPAGES.includes(v) ? 'more' : (v === 'more' ? 'more' : v);
  const backTab = UI.backTo === 'class' || v === 'class' ? 'schedule' : null;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === (SUBPAGES.includes(v) && backTab ? backTab : tab)));
  $('#fab').hidden = !['home', 'tasks', 'schedule', 'notes'].includes(v) && !(v === 'progress' && UI.progTab === 'grades') && !(v === 'class' && UI.classTab !== 'info');
  if (v === 'backup') fillStorageEstimate();
  updateBadge();
}
function go(v, track = true) {
  if (track && SUBPAGES.includes(v) && v !== UI.view) UI.backTo = UI.view; // remember where a sub-page was opened from
  if (!SUBPAGES.includes(v)) UI.backTo = null;
  UI.view = v; render({ anim: true }); window.scrollTo(0, 0);
}

// ----- Home -----
function viewHome() {
  const now = new Date();
  const hr = now.getHours();
  const greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const pending = S.tasks.filter(t => !t.done);
  const overdue = pending.filter(t => t.due && parseLocal(t.due) < now);
  const soon = pending.filter(t => { if (!t.due) return false; const d = parseLocal(t.due); return d >= now && d - now < DAY_MS; });
  const st = streaks();
  const wk = weekStats(0);
  let html = `<div class="card hero">
      <h2>${greet}! 👋</h2>
      <p class="muted small">${pending.length ? `You have ${plural(pending.length, 'pending task')}.` : 'No pending tasks. Nice work!'}</p>
      <div class="streak"><span class="${st.cur ? 'flame' : ''}">🔥</span> ${st.cur ? `${plural(st.cur, 'day')} streak${st.today ? '' : ' · study today to keep it!'}` : 'No streak yet · finish a task or focus session to start one'}</div>
    </div>`;

  if (overdue.length) html += `<div class="card alert" data-act="go" data-go="tasks"><span class="ico">⚠️</span><div class="grow"><b class="danger">${plural(overdue.length, 'overdue task')}</b><div class="small muted">Tap to catch up</div></div><span class="chev">›</span></div>`;
  if (soon.length) html += `<div class="card alert warn" data-act="go" data-go="tasks"><span class="ico">⏰</span><div class="grow"><b>${plural(soon.length, 'task')} due within 24 hours</b><div class="small muted ellip">${esc(soon.sort(byDue).map(t => t.title).join(', '))}</div></div><span class="chev">›</span></div>`;
  if (S.gc.inbox.length) html += `<div class="card alert info" data-act="gc-inbox"><span class="ico">📢</span><div class="grow"><b>${plural(S.gc.inbox.length, 'Classroom announcement')}</b><div class="small muted ellip">${esc(S.gc.inbox.map(a => codeOf(a.sid)).filter((v, i, a) => a.indexOf(v) === i).join(', '))} · tap to review</div></div><span class="chev">›</span></div>`;
  const attWarn = S.subjects.map(s => ({ s, st: attendanceStats(s.id) })).filter(x => ['over', 'edge', 'warn'].includes(x.st.status));
  if (attWarn.length) html += `<div class="card alert ${attWarn.some(x => x.st.status !== 'warn') ? '' : 'warn'}" data-act="att-open"><span class="ico">📋</span><div class="grow"><b>Attendance warning</b><div class="small muted ellip">${attWarn.map(x => `${esc(x.s.code)}: ${attendanceShort(x.st)}`).join(' · ')}</div></div><span class="chev">›</span></div>`;
  const hasData = S.tasks.length + S.grades.length + S.notes.length > 0;
  const lb = S.settings.lastBackup;
  if (hasData && (lb ? Date.now() - lb > 14 * DAY_MS : Date.now() - S.createdAt > 7 * DAY_MS)) html += `<div class="card alert info" data-act="go" data-go="backup"><span class="ico">💾</span><div class="grow"><b>Back up your data</b><div class="small muted">${lb ? 'Last backup ' + fmtDate(new Date(lb)) : 'You have never made a backup'}</div></div><span class="chev">›</span></div>`;

  const nextDate = capNextDate();
  if (nextDate) html += countdownCard(nextDate, 'data-act="cap-open"');

  // today's classes
  const today = classesOn(now.getDay());
  html += `<div class="card"><h3>Today's classes <button class="link" data-act="sched-open" data-v="today">See all</button></h3>`;
  html += today.length ? classList(today, true) : `<p class="small muted">${S.classes.length ? 'No classes today 🎉' : 'Add your class times in Classes → Week.'}</p>`;
  html += `</div>`;

  // upcoming tasks
  const upcoming = pending.filter(t => t.due).sort(byDue).slice(0, 5);
  html += `<div class="card"><h3>Up next <button class="link" data-act="go" data-go="tasks">All tasks</button></h3>`;
  html += upcoming.length ? upcoming.map(taskItem).join('') : `<p class="small muted">Nothing due. Tap + to add a task.</p>`;
  html += `</div>`;

  // week stats
  html += `<div class="sec">This week</div><div class="stats">
    <div class="stat"><b class="count">${wk.done}</b><span>tasks done</span></div>
    <div class="stat"><b>${fmtMin(wk.minutes)}</b><span>focus time</span></div>
    <div class="stat"><b class="count">${wk.onTimePct == null ? '—' : wk.onTimePct + '%'}</b><span>on time</span></div>
  </div>`;

  // subjects
  html += `<div class="card"><h3>Classes <button class="link" data-act="sched-open" data-v="classes">Open classes</button></h3>${S.subjects.map(s => {
    const ts = S.tasks.filter(t => t.subjectId === s.id);
    const d = ts.filter(t => t.done).length;
    const pct = ts.length ? Math.round((d / ts.length) * 100) : 0;
    const g = overallGrade(s.id);
    return `<div class="subj" style="--c:${s.color}" data-act="class-open" data-id="${s.id}">
      <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow small ellip">${esc(s.name)}</span><b class="small ${g == null ? '' : gradeClass(g)}">${fmtGrade(g, true)}</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="tiny muted" style="margin-top:4px">${ts.length ? `${d}/${ts.length} tasks done` : 'No tasks yet'}</div>
    </div>`;
  }).join('')}</div>`;

  // capstone mini
  const cs = capstoneSubject();
  const cdone = S.capstone.filter(m => m.done).length;
  if (S.capstone.length) {
    const next = S.capstone.find(m => !m.done);
    html += `<div class="card" style="--c:${cs?.color || 'var(--accent)'}" data-act="cap-open">
      <h3>Capstone progress <span class="link">${Math.round((cdone / S.capstone.length) * 100)}%</span></h3>
      <div class="bar"><i style="width:${(cdone / S.capstone.length) * 100}%"></i></div>
      <p class="small muted" style="margin-top:8px">${next ? 'Next: <b style="color:var(--text)">' + esc(next.label) + '</b>' : 'All milestones complete! 🎓'}</p>
      <p class="tiny muted" style="margin-top:4px">${S.cap.chapters.filter(c => c.status === 'approved').length}/${plural(S.cap.chapters.length, 'chapter')} approved${(r => r ? ` · <span class="warn">${plural(r, 'revision')} to fix</span>` : '')(S.cap.chapters.reduce((a, c) => a + openRevs(c), 0))}</p>
    </div>`;
  }
  html += `<button class="btn" data-act="go" data-go="focus">⏱️ Start a focus session</button>`;
  return html;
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
  const chips = `<div class="hchips"><button class="chip ${!sf ? 'on' : ''}" data-act="task-subj" data-v="">All subjects</button>${S.subjects.map(s => `<button class="chip ${sf === s.id ? 'on' : ''}" style="--c:${s.color}" data-act="task-subj" data-v="${s.id}">${esc(s.code)}</button>`).join('')}</div>`;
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

function viewAttendance() {
  return `<p class="hint">USTP rule (Student Handbook Ch. 8): absences of more than <b>17%</b> of a subject's contact hours, or <b>3 weeks in a row</b> of unexcused absences, mean <b>D/F</b>. 3 lates = 1 absence. Contact hours = your Schedule × ${S.settings.semWeeks} weeks.</p>`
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
  html += `</div><p class="hint">USTP grading (Student Handbook 2023): 3.00 (75%) is the lowest passing grade. 3.25–3.50 is Conditional, 3.75 or lower is Failed. Tap a subject to see scores or edit how it's computed.</p>`;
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
  const msPct = S.capstone.length ? Math.round((done / S.capstone.length) * 100) : 0;
  const pendingTasks = cs ? S.tasks.filter(t => t.subjectId === cs.id && !t.done).length : 0;
  const approved = C.chapters.filter(c => c.status === 'approved').length;
  const revs = C.chapters.reduce((a, c) => a + openRevs(c), 0);
  const last = capLastConsult();
  const sinceLast = last ? dayDiff(new Date(), parseDay(last.date)) : null;
  const now = new Date();

  // project overview
  let html = `<div class="card" style="--c:${col}">
      <div class="row"><span class="tag">${esc(cs?.code || 'Capstone')}</span><span class="grow"></span><button class="link small" data-act="cap-info">Edit</button></div>
      <h2 class="cap-title">${C.title ? esc(C.title) : '<span class="muted">Untitled project</span>'}</h2>
      <p class="small muted">${C.adviser ? 'Adviser: <b style="color:var(--text)">' + esc(C.adviser) + '</b>' : '<button class="link" data-act="cap-info">+ Add your title, adviser and group</button>'}</p>
      ${C.members ? `<p class="tiny muted" style="margin-top:4px">👥 ${esc(C.members)}</p>` : ''}
      <div class="sec" style="margin:14px 0 6px">Manuscript</div>
      <div class="bar"><i style="width:${capManuscriptPct()}%"></i></div>
      <p class="small muted" style="margin-top:6px">${capManuscriptPct()}% · ${approved} of ${plural(C.chapters.length, 'chapter')} approved${cs ? ` · <button class="link" data-act="subj-tasks" data-id="${cs.id}">${plural(pendingTasks, 'pending task')}</button>` : ''}</p>
    </div>
    <div class="stats">
      <div class="stat"><b class="count">${approved}/${C.chapters.length}</b><span>chapters approved</span></div>
      <div class="stat"><b class="count ${revs ? 'warn' : ''}">${revs}</b><span>revisions to fix</span></div>
      <div class="stat"><b class="count">${C.consults.length}</b><span>consultations</span></div>
    </div>`;

  // defense dates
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

  // chapters
  html += `<div class="card" style="--c:${col}"><h3>Chapters</h3>
    ${C.chapters.map(c => {
      const [k, label, p] = chStatus(c.status), n = openRevs(c);
      return `<div class="chap" data-act="ch-open" data-id="${c.id}">
        <div class="row"><b class="grow ellip small">${esc(c.name)}</b><span class="st st-${k}">${label}</span></div>
        <div class="bar"><i style="width:${p}%"></i></div>
        <div class="tiny muted">${n ? `<span class="warn">${plural(n, 'revision')} to fix</span>` : c.revs.length ? '✓ All revisions done' : 'No revision notes'}${c.status === 'review' && c.sentAt ? ` · with adviser for ${plural(Math.max(0, dayDiff(now, new Date(c.sentAt))), 'day')}` : ''}</div>
      </div>`;
    }).join('') || '<p class="small muted">No chapters yet.</p>'}
    <form class="inline-form" data-form="add-ch"><input name="name" placeholder="Add a chapter or section…" maxlength="80" required><button class="btn small primary" type="submit">Add</button></form>
  </div>`;

  // consultations
  const list = [...C.consults].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const shown = UI.capAllConsults ? list : list.slice(0, 4);
  html += `<div class="card" style="--c:${col}"><h3>Consultations <button class="link" data-act="cons-add">+ Log</button></h3>
    ${last ? `<p class="small ${sinceLast > 14 ? 'warn' : 'muted'}" style="margin-bottom:4px">${sinceLast > 14 ? '⚠️ ' : ''}Last one ${sinceLast <= 0 ? 'today' : sinceLast === 1 ? 'yesterday' : sinceLast + ' days ago'} (${esc(last.with)})${sinceLast > 14 ? ' · time to check in with your adviser' : ''}</p>` : ''}
    ${shown.map(consultRow).join('') || '<p class="small muted">Log each meeting with your adviser: what they said and what you need to do. Action items become tasks. Consultations are often part of your capstone grade, so this is your record.</p>'}
    ${list.length > 4 ? `<button class="btn link" data-act="cons-all">${UI.capAllConsults ? 'Show fewer' : `Show all ${list.length}`}</button>` : ''}
  </div>`;

  // milestones (original checklist)
  html += `<div class="card" style="--c:${col}">
      <h3>Milestones <span class="link">${msPct}%</span></h3>
      ${S.capstone.map(m => `<div class="ms ${m.done ? 'done' : ''}">
        <button class="check ${m.done ? 'on' : ''}" data-act="ms-toggle" data-id="${m.id}" aria-label="Toggle milestone"></button>
        <div class="grow"><div class="label">${esc(m.label)}</div>${m.done && m.doneAt ? `<div class="tiny muted">Done ${fmtDate(new Date(m.doneAt))}</div>` : ''}</div>
        <button class="x" data-act="ms-del" data-id="${m.id}" aria-label="Delete milestone">✕</button>
      </div>`).join('') || '<p class="small muted">No milestones yet.</p>'}
      <form class="inline-form" data-form="add-ms"><input name="label" placeholder="Add a milestone…" maxlength="80" required><button class="btn small primary" type="submit">Add</button></form>
    </div>`;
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
  return `<p class="hint">Week of ${fmtDate(w.start)} – ${fmtDate(endShown)} · ▲▼ = change from last week</p>
    <div class="stats">
      <div class="stat"><b class="count">${w.done}</b><span>tasks done</span>${delta(w.done, lw.done)}</div>
      <div class="stat"><b>${fmtMin(w.minutes)}</b><span>focus time</span>${delta(w.minutes, lw.minutes, fmtMin)}</div>
      <div class="stat"><b class="count">${w.onTimePct == null ? '—' : w.onTimePct + '%'}</b><span>on time</span></div>
    </div>
    <div class="card"><h3>Streak</h3><div class="row"><div class="grow"><div class="big" style="margin:0"><span class="${st.cur ? 'flame' : ''}">🔥</span> <span class="count">${st.cur}</span></div><div class="small muted">current ${st.cur === 1 ? 'day' : 'days'}</div></div><div class="grow"><div class="big" style="margin:0">🏆 <span class="count">${st.best}</span></div><div class="small muted">best streak</div></div></div></div>
    <div class="card"><h3>Focus · last 7 days</h3>
      <div class="chart">${days.map(x => `<div class="col ${x.today ? 'today' : ''}"><em>${x.minutes ? fmtMin(x.minutes) : ''}</em><i style="height:${(x.minutes / maxM) * 100}%"></i><span>${x.today ? 'Today' : DAYS[x.d.getDay()]}</span></div>`).join('')}</div>
      <p class="small muted" style="margin-top:10px">Tasks completed: ${days.map(x => x.tasks).reduce((a, b) => a + b, 0)} in the last 7 days</p>
    </div>
    <div class="card"><h3>By subject · this week</h3>${S.subjects.map(s => `<div class="subj" style="--c:${s.color}">
      <div class="row"><span class="tag">${esc(s.code)}</span><span class="grow small muted">${plural(w.per[s.id].done, 'task')} · ${fmtMin(w.per[s.id].minutes)} focus</span></div>
      <div class="bar"><i style="width:${(w.per[s.id].minutes / maxSubj) * 100}%"></i></div></div>`).join('')}</div>
    <div class="card"><h3>Looking ahead</h3>
      <p>${plural(next7, 'task')} due in the next 7 days${overdue ? ` · <span class="danger">${overdue} overdue</span>` : ''}</p>
      <p class="small muted">${w.sessions ? `${plural(w.sessions, 'focus session')} this week. Keep it up!` : 'Try one 25-minute focus session today.'}</p>
    </div>`;
}

// ----- More -----
function viewMore() {
  const lb = S.settings.lastBackup;
  const items = [
    ['notes', '📝', 'Notes', `${plural(S.notes.length, 'note')} · class notes & whiteboard photos`],
    ['tools', '🧮', 'Networking tools', 'Subnet calculator, practice quiz & IT325 flashcards'],
    ['focus', '⏱️', 'Focus timer', 'Pomodoro study sessions'],
    ['resources', '📚', 'Study resources', 'Free books, courses & videos per subject'],
    ['settings', '⚙️', 'Settings', 'Subjects, grading, PIN lock, theme'],
    ['gc', '🏫', 'Google Classroom', S.gc.clientId ? gcStatus() : 'Import assignments automatically'],
    ['backup', '💾', 'Backup & restore', lb ? 'Last backup ' + fmtDate(new Date(lb)) : 'No backup yet'],
    ['about', '🔒', 'Privacy', 'Where your data is stored'],
  ];
  return `<div class="card">${items.map(([v, i, t, d]) => `<button class="row-btn" ${v === 'gc' ? 'data-act="gc-open"' : `data-act="go" data-go="${v}"`}><span class="ico">${i}</span><span class="grow"><b>${t}</b><small>${esc(d)}</small></span><span class="chev">›</span></button>`).join('')}</div>
    <p class="tiny muted" style="text-align:center">SemTrack v${APP_VERSION} · works offline</p>`;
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
  return `<p class="small muted" style="margin:0 4px 12px">Your instructors, rooms, consultation hours and class links in one place. Tap <b>Edit</b> on a subject to fill it in during the first week.</p>` +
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
  let html = `<div class="card upcoming"><h3>Upcoming <button class="link" data-act="class-tab" data-v="work">View all</button></h3>
    ${pend.length ? pend.slice(0, 3).map(taskItem).join('') : '<p class="small muted">Woohoo, no work due soon!</p>'}
  </div>`;
  const tools = [
    capstoneSubject()?.id === s.id && `<button class="row-btn" data-act="cap-open"><span class="ico">🎓</span><span class="grow"><b>Capstone toolkit</b><small>Chapters, consultations, defense countdown</small></span><span class="chev">›</span></button>`,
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
  html += `<div class="card"><h3>Notes <button class="link" data-act="ci-notes" data-id="${s.id}">All notes</button></h3>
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
  return chips + `<p class="hint">Everything here is free and legal. Links open in Safari and need internet. Avoid sites offering “free PDFs” of paid books: they're pirated and often carry malware.</p>` + cards;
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
        <label class="field"><span>Semester length (weeks)</span><input name="semWeeks" type="number" inputmode="numeric" min="1" max="30" value="${st.semWeeks}" required></label>
        <label class="field"><span>Count excused absences?</span>${sel('countExcused', [['no', 'No'], ['yes', 'Yes']], st.countExcused ? 'yes' : 'no')}</label>
      </div>
      <p class="hint">The handbook says a semester has at least 18 weeks. Turn on "Count excused absences" if your instructor counts them toward the 17% limit.</p>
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
    const mb = est ? (est.usage / 1048576).toFixed(1) : '?';
    el.textContent = `About ${mb} MB used on this device.${persisted ? ' Storage is marked as persistent.' : ''}`;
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

const VIEWS = { class: viewClass, classinfo: viewClassInfo, tools: viewTools, resources: viewResources, home: viewHome, tasks: viewTasks, schedule: viewSchedule, progress: viewProgress, more: viewMore, notes: viewNotes, focus: viewFocus, settings: viewSettings, backup: viewBackup, about: viewAbout };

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
    if (reg) { await reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: title + body }); return true; }
    new Notification(title, { body, icon: 'icons/icon-192.png' });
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
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#0e1015' : '#f3f4f8');
}
darkMQ.addEventListener?.('change', () => S && applyTheme());

// ---------- actions (event delegation) ----------
const ACT = {
  go: el => go(el.dataset.go),
  back: () => {
    const v = UI.view;
    const to = v === 'class' ? 'schedule' : UI.backTo && UI.backTo !== v ? UI.backTo : 'more';
    if (to === 'schedule') UI.schedMode = 'classes';
    UI.backTo = to === 'class' ? 'schedule' : null;
    go(to, false);
  },
  fab: () => ({ class: () => (UI.classTab === 'grades' ? gradeForm(UI.classId) : taskForm(null, { subjectId: UI.classId })), home: taskForm, tasks: taskForm, schedule: () => (UI.schedMode === 'attend' ? attendanceForm() : classForm()), notes: noteForm, progress: gradeForm })[UI.view]?.(),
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
  'cap-open': () => { UI.progTab = 'capstone'; go('progress'); },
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
  'cons-all': () => { UI.capAllConsults = !UI.capAllConsults; render(); },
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
};
document.addEventListener('input', e => {
  const k = e.target.dataset?.input;
  if (k && INP[k]) INP[k](e.target);
});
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
// Shows the icon for about a second on launch, then fades into the app (or the PIN screen).
const SPLASH_MIN = 1000;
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
