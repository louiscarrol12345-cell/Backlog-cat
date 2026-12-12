(() => {
'use strict';
const KEY = 'backlogcat_v4', OLD_KEY = 'backlogcat_v2', VERSION = 4;
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return dk(d) === k ? d : null;
};
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const int = (v, min, max, fb = min) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
};
const half = (v, min, max, fb) => {
  const n = Math.round(Number(v) * 2) / 2;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = d => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/* ---------- state, schema v4 ---------- */
const defaults = () => ({
  v: VERSION,
  start: dk(new Date()),
  subjects: [['phy', 'Physics', 64], ['mat', 'Maths', 31], ['pc', 'Physical Chemistry', 42], ['ic', 'Inorganic Chemistry', 40]]
    .map(([id, name, total]) => ({ id, name, total, done: 0 })),
  log: {},            // { 'YYYY-MM-DD': { subjectId: count } }
  daily: 4, sun: 2, rest: [], deadline: '',
  sound: true, haptic: true, theme: 'auto', remind: ''
});

function sanitize(raw) {
  const s = defaults();
  if (!raw || typeof raw !== 'object') return s;
  if (parseKey(raw.start || raw.startDate)) s.start = raw.start || raw.startDate;
  if (Array.isArray(raw.subjects) && raw.subjects.length) {
    const ids = new Set();
    s.subjects = raw.subjects.slice(0, 12).map((x, i) => {
      x = x || {};
      let id = String(x.id || 's' + i).slice(0, 20);
      while (ids.has(id)) id += 'x';
      ids.add(id);
      const total = int(x.total, 0, 999, 0);
      return { id, name: String(x.name || 'Subject').slice(0, 30), total, done: int(x.done, 0, total, 0) };
    });
  }
  const ids = new Set(s.subjects.map(x => x.id));
  const log = raw.log && typeof raw.log === 'object' ? raw.log : {};
  const sub = raw.subLog && typeof raw.subLog === 'object' ? raw.subLog : {};
  for (const k of Object.keys(log)) {
    if (!parseKey(k)) continue;
    const src = sub[k] && typeof sub[k] === 'object' ? sub[k] : (log[k] && typeof log[k] === 'object' ? log[k] : { _: log[k] });
    const o = {};
    for (const id of Object.keys(src)) {
      const n = int(src[id], 0, 99, 0);
      if (n && (ids.has(id) || id === '_')) o[id] = n;
    }
    if (Object.keys(o).length) s.log[k] = o;
  }
  s.daily = half(raw.daily ?? raw.planDaily, 0.5, 12, 4);
  s.sun = half(raw.sun ?? raw.planSun, 0, 12, 2);
  if (Array.isArray(raw.rest)) s.rest = [...new Set(raw.rest.map(Number).filter(n => n >= 0 && n <= 6))];
  s.deadline = parseKey(raw.deadline) ? raw.deadline : '';
  s.sound = raw.sound !== false && raw.muted !== true;
  s.haptic = raw.haptic !== false;
  s.theme = ['auto', 'dark', 'light'].includes(raw.theme) ? raw.theme : 'auto';
  s.remind = /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.remind) ? raw.remind : '';
  return s;
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY);
    return sanitize(raw ? JSON.parse(raw) : null);
  } catch {
    try { if (raw) localStorage.setItem(KEY + '_corrupt', raw); } catch { /* ignore */ }
    return defaults();
  }
}
let S = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Could not save. Storage may be full.'); }
}

/* ---------- planning ---------- */
const dayTotal = k => Object.values(S.log[k] || {}).reduce((a, b) => a + b, 0);
const subjDone = (k, id) => (S.log[k] && S.log[k][id]) || 0;
const targetExact = d => S.rest.includes(d.getDay()) ? 0 : d.getDay() === 0 ? S.sun : S.daily;
const remainingOf = x => Math.max(0, x.total - x.done);
const remaining = () => S.subjects.reduce((a, x) => a + remainingOf(x), 0);
const pctDone = () => {
  const t = S.subjects.reduce((a, x) => a + x.total, 0);
  return t ? S.subjects.reduce((a, x) => a + x.done, 0) / t : 0;
};

/** Split today's target across subjects in proportion to what each had left this morning. */
function allocateToday(now) {
  const k = dk(now);
  const start = S.subjects.map(x => remainingOf(x) + subjDone(k, x.id));
  const sum = start.reduce((a, b) => a + b, 0);
  const n = Math.min(Math.ceil(targetExact(now)), sum);
  const out = start.map(() => 0);
  if (!n) return out;
  const exact = start.map(w => n * w / sum);
  exact.forEach((e, i) => { out[i] = Math.floor(e); });
  let left = n - out.reduce((a, b) => a + b, 0);
  exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => { out[i]++; });
  return out.map((v, i) => Math.min(v, start[i]));
}

function finishDate(now) {
  let rem = remaining();
  if (rem <= 0) return new Date(now);
  rem -= Math.max(0, targetExact(now) - dayTotal(dk(now)));
  for (let i = 1; i <= 1500; i++) {
    const d = addDays(now, i);
    rem -= targetExact(d);
    if (rem <= 0) return d;
  }
  return null;
}

function studyDaysUntil(now, end) {
  let n = 0;
  for (let d = new Date(now); d <= end && n < 2000; d = addDays(d, 1)) if (targetExact(d) > 0) n++;
  return n;
}

function missedRecently(now) {
  let missed = 0;
  for (let i = 1; i <= 7; i++) {
    const d = addDays(now, -i), k = dk(d);
    if (k < S.start) break;
    missed += Math.max(0, Math.ceil(targetExact(d)) - dayTotal(k));
  }
  return missed;
}

function streakDays(now) {
  let s = 0;
  for (let i = 0; i < 400; i++) {
    const d = addDays(now, -i);
    if (S.rest.includes(d.getDay())) continue;
    if (dayTotal(dk(d)) > 0) s++;
    else if (i > 0) break;
  }
  return s;
}

function daysAway(now) {
  let n = 0;
  for (let i = 1; i <= 30; i++) {
    const d = addDays(now, -i);
    if (dayTotal(dk(d)) > 0) return n;
    if (dk(d) < S.start) return 0;
    if (!S.rest.includes(d.getDay())) n++;
  }
  return n;
}

/* ---------- feedback: sound, haptics, toast ---------- */
let ac, toastT;
function tone(freqs) {
  if (!S.sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    freqs.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.12;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.07, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + 0.5);
    });
  } catch { /* audio unavailable */ }
}
const buzz = p => { if (S.haptic && navigator.vibrate) navigator.vibrate(p); };
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 2400);
}

/* ---------- cat ---------- */
const STAGES = [['Kitten', 0], ['Young cat', 0.25], ['Adult cat', 0.5], ['Majestic cat', 0.8]];
const stageOf = p => STAGES.reduce((a, [, min], i) => (p >= min ? i : a), 0);
const LINES = {
  happy: ['That was a great session. I\'m purring.', 'Look at us go!', 'Every lecture counts. Thank you!'],
  calm: ['Ready when you are. One lecture is a good start.', 'Small steps. I\'m right here.', 'Pick the easiest one first?'],
  sad: ['I missed you. No pressure, one lecture is plenty.', 'Welcome back! We\'ll go gently today.'],
  done: ['All done for today. Rest well!', 'Today\'s plan is complete. I\'m proud of you.']
};
const pick = a => a[Math.floor(Math.random() * a.length)];
let sayCache = { key: '', text: '' };
function renderCat(now, doneToday, planned) {
  const p = pctDone(), st = stageOf(p), away = daysAway(now);
  const sad = away >= 2 && doneToday === 0;
  const mood = remaining() === 0 || (planned > 0 && doneToday >= planned) ? 'done' : doneToday > 0 ? 'happy' : sad ? 'sad' : 'calm';
  const cat = $('cat');
  cat.dataset.stage = st;
  cat.classList.toggle('sad', sad);
  $('stageName').textContent = `${STAGES[st][0]} · ${Math.round(p * 100)}% of backlog cleared`;
  $('pctBar').style.width = `${p * 100}%`;
  $('pctBar').classList.toggle('done', p >= 1);
  const key = mood + dk(now);
  if (sayCache.key !== key) sayCache = { key, text: pick(LINES[mood]) };
  $('say').textContent = remaining() === 0 ? 'Backlog cleared! You did it.' : sayCache.text;
}
function celebrate() {
  const b = $('catBtn');
  b.classList.remove('jump', 'purr');
  void b.offsetWidth;
  b.classList.add('jump', 'purr');
  setTimeout(() => b.classList.remove('jump', 'purr'), 1000);
  for (let i = 0; i < 5; i++) {
    const h = document.createElement('span');
    h.className = 'heart'; h.textContent = '❤';
    h.style.setProperty('--dx', `${(i - 2) * 22}px`);
    h.style.animationDelay = `${i * 70}ms`;
    $('hearts').appendChild(h);
    setTimeout(() => h.remove(), 1500);
  }
  tone([523, 659, 784]);
  buzz(20);
}

/* ---------- rendering ---------- */
function render() {
  const now = new Date(), k = dk(now);
  const alloc = allocateToday(now);
  const planned = alloc.reduce((a, b) => a + b, 0);
  const doneToday = dayTotal(k);
  S.subjects.forEach(x => { x.total = Math.max(x.total, 0); });
  renderToday(now, k, alloc, planned, doneToday);
  renderFinish(now);
  renderProgress(now);
  renderCat(now, doneToday, planned);
  const st = streakDays(now);
  $('streak').textContent = st ? `🔥 ${st} day${st > 1 ? 's' : ''}` : '🐾 Start today';
  applyTheme();
}

function renderToday(now, k, alloc, planned, doneToday) {
  const frac = planned ? Math.min(1, doneToday / planned) : (doneToday ? 1 : 0);
  const arc = $('ringArc');
  arc.style.strokeDashoffset = 100 - frac * 100;
  arc.classList.toggle('done', frac >= 1 && planned > 0);
  $('ringTxt').innerHTML = planned && doneToday > planned ? `${doneToday} of ${planned}<small>+${doneToday - planned} extra. Nice!</small>` : planned ? `${doneToday} of ${planned}<small>lectures today</small>` : `${doneToday}<small>${S.rest.includes(now.getDay()) ? 'rest day' : 'lectures today'}</small>`;
  $('todayNote').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
  const rows = S.subjects.map((x, i) => {
    const cnt = subjDone(k, x.id);
    if (!alloc[i] && !cnt && !remainingOf(x)) return '';
    const slots = Math.max(alloc[i], cnt);
    const chips = Array.from({ length: slots }, (_, j) =>
      `<button type="button" data-s="${esc(x.id)}" data-i="${j}" aria-pressed="${j < cnt}" aria-label="${esc(x.name)} lecture ${j + 1}">${j < cnt ? '✓' : ''}</button>`).join('');
    const more = remainingOf(x) > 0 ? `<button type="button" class="ghost" data-add="${esc(x.id)}" aria-label="Add one more ${esc(x.name)} lecture">+1</button>` : '';
    return `<div class="row"><b>${esc(x.name)}<small>${remainingOf(x)} left</small></b><div class="chips">${chips}${more}</div></div>`;
  }).join('');
  $('today').innerHTML = rows || '<p class="sub">Nothing left. Enjoy the rest!</p>';
}

function renderFinish(now) {
  const rem = remaining(), el = $('finish');
  if (rem <= 0) { el.innerHTML = '<div class="fin-date">All clear 🎉</div><p class="sub">Every lecture is done.</p>'; return; }
  const fd = finishDate(now);
  let html = fd
    ? `<div class="fin-date">${fmt(fd)}</div><p class="sub">${rem} lectures left at your current pace. This updates itself when you miss a day or get ahead.</p>`
    : '<div class="fin-date">Set a pace</div><p class="sub">All days are rest days. Pick at least one study day in Settings.</p>';
  const dl = parseKey(S.deadline);
  if (dl && fd) {
    if (fd <= dl) {
      const slack = Math.round((dl - fd) / 864e5);
      html += `<div class="note">On track for ${fmt(dl)}${slack ? `, with ${slack} day${slack > 1 ? 's' : ''} to spare` : ''}.</div>`;
    } else {
      const days = studyDaysUntil(now, dl);
      html += days
        ? `<div class="note">To finish by ${fmt(dl)}, aim for about ${(rem / days).toFixed(1)} a day. Small adjustments are fine.</div>`
        : `<div class="note">${fmt(dl)} has passed. Pick a new target date in Settings.</div>`;
    }
  }
  const extra = dayTotal(dk(now)) - Math.ceil(targetExact(now));
  if (extra > 0 && fd) html += `<div class="note">You did ${extra} extra today, so your finish date moved closer. Tomorrow's plan stays the same.</div>`;
  const missed = missedRecently(now);
  if (missed > 0 && fd) {
    const n = Math.min(7, missed);
    html += `<div class="note">You have ${missed} lecture${missed > 1 ? 's' : ''} to catch up from this week. One extra a day for ${n} day${n > 1 ? 's' : ''} brings you back. No rush.</div>`;
  }
  el.innerHTML = html;
}

function renderProgress(now) {
  $('subjects').innerHTML = S.subjects.map(x => {
    const p = x.total ? x.done / x.total * 100 : 0;
    return `<div class="prow"><div><span>${esc(x.name)}</span><span class="sub">${x.done}/${x.total}</span></div><div class="bar"><i class="${p >= 100 ? 'done' : ''}" style="width:${p}%"></i></div></div>`;
  }).join('');
  let html = '';
  const days = Array.from({ length: 7 }, (_, i) => addDays(now, i - 6));
  const peak = Math.max(1, ...days.map(d => Math.max(dayTotal(dk(d)), Math.ceil(targetExact(d)))));
  for (const d of days) {
    const n = dayTotal(dk(d)), t = Math.ceil(targetExact(d));
    const cls = n && n >= t ? 'm' : n ? 'd' : '';
    html += `<div class="${dk(d) === dk(now) ? 'now' : ''}" title="${fmt(d)}: ${n} done"><i class="${cls}" style="height:${Math.max(4, n / peak * 100)}%"></i>${d.toLocaleDateString(undefined, { weekday: 'narrow' })}</div>`;
  }
  $('week').innerHTML = html;
}

/* ---------- actions ---------- */
function setTodayCount(id, n) {
  const x = S.subjects.find(s => s.id === id);
  if (!x) return;
  const k = dk(new Date()), cur = subjDone(k, id);
  const newDone = int(x.done + (n - cur), 0, x.total, x.done);
  const real = newDone - x.done;
  if (!real) return;
  x.done = newDone;
  const c = cur + real;
  S.log[k] = S.log[k] || {};
  if (c > 0) S.log[k][id] = c; else delete S.log[k][id];
  if (!Object.keys(S.log[k]).length) delete S.log[k];
  save();
  sayCache = { key: '', text: '' };
  render();
  if (real > 0) celebrate(); else buzz(8);
}

$('today').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const k = dk(new Date());
  if (b.dataset.add) return setTodayCount(b.dataset.add, subjDone(k, b.dataset.add) + 1);
  if (b.dataset.s) {
    const i = +b.dataset.i, cur = subjDone(k, b.dataset.s);
    setTodayCount(b.dataset.s, i < cur ? i : i + 1);
  }
});
$('catBtn').addEventListener('click', () => {
  const b = $('catBtn');
  b.classList.add('purr');
  setTimeout(() => b.classList.remove('purr'), 1000);
  tone([392, 440]); buzz(10);
});

/* ---------- settings ---------- */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function fillSettings() {
  $('daily').value = S.daily; $('sun').value = S.sun; $('deadline').value = S.deadline;
  $('theme').value = S.theme; $('sound').checked = S.sound; $('haptic').checked = S.haptic; $('remind').value = S.remind;
  $('rest').innerHTML = '<legend>Rest days</legend>' + DAYS.map((d, i) => `<label><input type="checkbox" data-day="${i}" ${S.rest.includes(i) ? 'checked' : ''}>${d}</label>`).join('');
  $('subjEdit').innerHTML = '<div class="srow sub"><span>Subject</span><span>Done</span><span>Total</span><span></span></div>' +
    S.subjects.map((x, i) => `<div class="srow"><input type="text" maxlength="30" data-i="${i}" data-f="name" value="${esc(x.name)}" aria-label="Subject name"><input type="number" min="0" max="${x.total}" data-i="${i}" data-f="done" value="${x.done}" aria-label="${esc(x.name)} done"><input type="number" min="0" max="999" data-i="${i}" data-f="total" value="${x.total}" aria-label="${esc(x.name)} total"><button type="button" class="ghost danger sm" data-del="${i}" aria-label="Remove ${esc(x.name)}">✕</button></div>`).join('');
  $('remindNote').textContent = 'Reminders show while the app is open or running in the background. Phones may limit this.';
}
function commit(msg) { save(); render(); if (msg) toast(msg); }

$('openSet').addEventListener('click', () => { fillSettings(); $('set').showModal(); });
$('daily').addEventListener('change', e => { S.daily = half(e.target.value, 0.5, 12, S.daily); e.target.value = S.daily; commit(); });
$('sun').addEventListener('change', e => { S.sun = half(e.target.value, 0, 12, S.sun); e.target.value = S.sun; commit(); });
$('deadline').addEventListener('change', e => { S.deadline = parseKey(e.target.value) ? e.target.value : ''; commit(); });
$('clearDl').addEventListener('click', () => { S.deadline = ''; $('deadline').value = ''; commit(); });
$('rest').addEventListener('change', e => {
  const d = +e.target.dataset.day;
  S.rest = S.rest.filter(x => x !== d);
  if (e.target.checked) S.rest.push(d);
  if (S.rest.length >= 7) { S.rest = S.rest.filter(x => x !== d); e.target.checked = false; toast('Keep at least one study day.'); }
  commit();
});
$('subjEdit').addEventListener('change', e => {
  const t = e.target, x = S.subjects[+t.dataset.i];
  if (!x) return;
  if (t.dataset.f === 'name') x.name = t.value.trim().slice(0, 30) || x.name;
  if (t.dataset.f === 'total') x.total = int(t.value, 0, 999, x.total);
  if (t.dataset.f === 'done') x.done = int(t.value, 0, 999, x.done);
  x.done = Math.min(x.done, x.total);
  fillSettings();
  commit('Saved');
});
$('addSub').addEventListener('click', () => {
  if (S.subjects.length >= 12) return toast('You can have up to 12 subjects.');
  S.subjects.push({ id: 's' + Date.now().toString(36), name: 'New subject', total: 20, done: 0 });
  fillSettings();
  commit('Subject added. Rename it and set its numbers.');
});
$('subjEdit').addEventListener('click', e => {
  const b = e.target.closest('[data-del]');
  if (!b) return;
  const x = S.subjects[+b.dataset.del];
  if (!x) return;
  if (S.subjects.length <= 1) return toast('Keep at least one subject.');
  if (!confirm(`Remove ${x.name}? Its lecture history will be deleted too.`)) return;
  S.subjects = S.subjects.filter(s => s !== x);
  for (const k of Object.keys(S.log)) {
    delete S.log[k][x.id];
    if (!Object.keys(S.log[k]).length) delete S.log[k];
  }
  fillSettings();
  commit('Subject removed');
});
$('theme').addEventListener('change', e => { S.theme = e.target.value; commit(); });
$('sound').addEventListener('change', e => { S.sound = e.target.checked; commit(); });
$('haptic').addEventListener('change', e => { S.haptic = e.target.checked; commit(); });
$('remind').addEventListener('change', async e => {
  S.remind = e.target.value;
  if (S.remind && 'Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch { /* ignore */ }
  }
  if (S.remind && (!('Notification' in window) || Notification.permission === 'denied')) toast('Notifications are not available here.');
  commit();
});
function applyTheme() {
  document.documentElement.dataset.theme = S.theme;
  const dark = S.theme === 'dark' || (S.theme === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#141b34' : '#f5f0e6';
}

/* ---------- backup ---------- */
$('exp').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'backlog-cat', exportedAt: new Date().toISOString(), ...S }, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `backlog-cat-${dk(new Date())}.json` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Backup exported');
});
$('impLbl').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('imp').click(); } });
$('imp').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 1048576) return toast('Import failed: file is over 1 MB');
  const r = new FileReader();
  r.onerror = () => toast('Import failed: could not read the file');
  r.onload = () => {
    try {
      const p = JSON.parse(String(r.result));
      if (!p || !Array.isArray(p.subjects)) return toast('Import failed: not a Backlog Cat backup');
      S = sanitize(p);
      commit('Backup restored');
      fillSettings();
    } catch { toast('Import failed: file is not valid JSON'); }
  };
  r.readAsText(f);
});
$('rst').addEventListener('click', () => {
  if (!confirm('Reset everything on this device? Export a backup first if you want a copy.')) return;
  const keep = { theme: S.theme, sound: S.sound, haptic: S.haptic };
  S = Object.assign(defaults(), keep);
  commit('Reset done');
  fillSettings();
});

/* ---------- PWA ---------- */
let installEvt, waitingSW, swReg;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('inst').hidden = false; });
$('inst').addEventListener('click', async () => {
  if (!installEvt) return;
  const ev = installEvt; installEvt = null; $('inst').hidden = true;
  try { ev.prompt(); await ev.userChoice; } catch { /* ignore */ }
});
window.addEventListener('appinstalled', () => { $('inst').hidden = true; toast('Backlog Cat installed'); });
$('updBtn').addEventListener('click', () => { if (waitingSW) waitingSW.postMessage({ type: 'SKIP_WAITING' }); $('upd').hidden = true; });
if ('serviceWorker' in navigator) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    const ask = w => { waitingSW = w; $('upd').hidden = false; };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); });
    });
  }).catch(() => {});
}

/* ---------- midnight rollover and reminders ---------- */
let lastDay = dk(new Date());
function heartbeat() {
  const now = new Date(), k = dk(now);
  if (k !== lastDay) { lastDay = k; sayCache = { key: '', text: '' }; render(); }
  if (S.remind && 'Notification' in window && Notification.permission === 'granted' && swReg) {
    const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    let sent = '';
    try { sent = localStorage.getItem('bc_notified'); } catch { /* ignore */ }
    if (hm >= S.remind && sent !== k && dayTotal(k) === 0 && targetExact(now) > 0) {
      swReg.showNotification('Backlog Cat', { body: 'Your cat is ready. One lecture is a great start.', icon: 'icon-192.png', tag: 'daily' }).catch(() => {});
      try { localStorage.setItem('bc_notified', k); } catch { /* ignore */ }
    }
  }
}
setInterval(heartbeat, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);

save();
render();
})();
