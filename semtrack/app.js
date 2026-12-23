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
    capstone: milestones.map(label => ({ id: uid(), label, done: false, doneAt: null })),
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
  return s;
}

let S = null;
let saveTimer = null;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 250); }
function flushSave() { clearTimeout(saveTimer); if (S) DB.set('state', S).catch(e => { console.error(e); toast('⚠️ Could not save. Storage may be full.'); }); }

const UI = { view: 'home', taskFilter: 'pending', taskSubject: '', schedMode: 'today', progTab: 'grades', notesSubject: '', resSubject: '' };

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
const TITLES = { resources: 'Study resources', home: 'Today', tasks: 'Tasks', schedule: 'Schedule', progress: 'Progress', more: 'More', notes: 'Notes', focus: 'Focus', settings: 'Settings', backup: 'Backup', about: 'Privacy' };
const SUBPAGES = ['notes', 'focus', 'resources', 'settings', 'backup', 'about'];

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
  $('#title').textContent = TITLES[v];
  $('#subtitle').textContent = v === 'home'
    ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    : '';
  $('#subtitle').hidden = v !== 'home';
  $('#back').hidden = !SUBPAGES.includes(v);
  $('#view').innerHTML = VIEWS[v]();
  if (opts.anim && motionOK()) animateView();
  const tab = SUBPAGES.includes(v) ? 'more' : v;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === tab));
  $('#fab').hidden = !['home', 'tasks', 'schedule', 'notes'].includes(v) && !(v === 'progress' && UI.progTab === 'grades');
  if (v === 'backup') fillStorageEstimate();
  updateBadge();
}
function go(v) { UI.view = v; render({ anim: true }); window.scrollTo(0, 0); }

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

  // today's classes
  const today = classesOn(now.getDay());
  html += `<div class="card"><h3>Today's classes <button class="link" data-act="go" data-go="schedule">See all</button></h3>`;
  html += today.length ? classList(today, true) : `<p class="small muted">${S.classes.length ? 'No classes today 🎉' : 'Add your class schedule in the Schedule tab.'}</p>`;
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
  html += `<div class="card"><h3>Subjects</h3>${S.subjects.map(s => {
    const ts = S.tasks.filter(t => t.subjectId === s.id);
    const d = ts.filter(t => t.done).length;
    const pct = ts.length ? Math.round((d / ts.length) * 100) : 0;
    const g = overallGrade(s.id);
    return `<div class="subj" style="--c:${s.color}" data-act="subj-tasks" data-id="${s.id}">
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
  const end = new Date(d.getTime() + 30 * 60000);
  const ie = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SemTrack//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${t.id}@semtrack.local`, `DTSTAMP:${stamp}`, `DTSTART:${f(d)}`, `DTEND:${f(end)}`,
    `SUMMARY:${ie(codeOf(t.subjectId) + ' · ' + t.title)}`, `DESCRIPTION:${ie(t.type + (t.notes ? '\n' + t.notes : ''))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Due tomorrow', 'TRIGGER:-P1D', 'END:VALARM',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Due in 1 hour', 'TRIGGER:-PT1H', 'END:VALARM',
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
  const seg = `<div class="seg">${[['today', 'Today'], ['week', 'Week'], ['attend', 'Attendance']].map(([k, l]) => `<button class="${m === k ? 'on' : ''}" data-act="sched-mode" data-v="${k}">${l}</button>`).join('')}</div>`;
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
  html += S.subjects.map(s => {
    const o = overallGrade(s.id);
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
  }).join('');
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

function viewCapstone() {
  const cs = capstoneSubject();
  const done = S.capstone.filter(m => m.done).length;
  const pct = S.capstone.length ? Math.round((done / S.capstone.length) * 100) : 0;
  const pendingTasks = cs ? S.tasks.filter(t => t.subjectId === cs.id && !t.done).length : 0;
  return `<div class="card" style="--c:${cs?.color || 'var(--accent)'}">
      <div class="row"><span class="tag">${esc(cs?.code || 'Capstone')}</span><span class="grow small muted ellip">${esc(cs?.name || 'Capstone project')}</span></div>
      <div class="big count">${pct}%</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <p class="small muted" style="margin-top:8px">${done} of ${plural(S.capstone.length, 'milestone')} done${cs ? ` · <button class="link" data-act="subj-tasks" data-id="${cs.id}">${plural(pendingTasks, 'pending task')}</button>` : ''}</p>
    </div>
    <div class="card" style="--c:${cs?.color || 'var(--accent)'}">
      <h3>Milestones</h3>
      ${S.capstone.map(m => `<div class="ms ${m.done ? 'done' : ''}">
        <button class="check ${m.done ? 'on' : ''}" data-act="ms-toggle" data-id="${m.id}" aria-label="Toggle milestone"></button>
        <div class="grow"><div class="label">${esc(m.label)}</div>${m.done && m.doneAt ? `<div class="tiny muted">Done ${fmtDate(new Date(m.doneAt))}</div>` : ''}</div>
        <button class="x" data-act="ms-del" data-id="${m.id}" aria-label="Delete milestone">✕</button>
      </div>`).join('') || '<p class="small muted">No milestones yet.</p>'}
      <form class="inline-form" data-form="add-ms"><input name="label" placeholder="Add a milestone…" maxlength="80" required><button class="btn small primary" type="submit">Add</button></form>
    </div>`;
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

const VIEWS = { resources: viewResources, home: viewHome, tasks: viewTasks, schedule: viewSchedule, progress: viewProgress, more: viewMore, notes: viewNotes, focus: viewFocus, settings: viewSettings, backup: viewBackup, about: viewAbout };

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
  back: () => go('more'),
  fab: () => ({ home: taskForm, tasks: taskForm, schedule: () => (UI.schedMode === 'attend' ? attendanceForm() : classForm()), notes: noteForm, progress: gradeForm })[UI.view]?.(),
  'close-sheet': closeSheet,

  'toggle-task': el => {
    const t = task(el.dataset.id);
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? Date.now() : null;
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
