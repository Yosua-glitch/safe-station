/* Lofi Station - core: page navigation without reloads, storage, nav, Pomodoro, notes, tasks.
   Pages are swapped in place (like a single-page app) so the audio engine in audio.js is never
   destroyed. Every page is still its own real .html file with its own URL. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = s => { s = Math.max(0, Math.floor(+s || 0)); return String(s / 60 | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- storage: namespaced, never throws ---------- */
/* Keys start with "lofi." because every repo on username.github.io shares one localStorage. */
const KEY = 'lofi.';
const LS = {
  get(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} },
  getRaw(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : v; } catch (e) { return d; } },
  setRaw(k, v) { try { localStorage.setItem(KEY + k, v); } catch (e) {} }
};

const Lofi = window.Lofi = { $, $$, fmt, esc, LS, pages: {}, timers: [] };
Lofi.page = (name, fn) => { Lofi.pages[name] = fn; };
Lofi.every = (fn, ms) => { const id = setInterval(fn, ms); Lofi.timers.push(id); return id; };   /* cleared on page change */

/* ---------- credits.csv (shared by the credits page and the music list) ---------- */
function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x.trim())) rows.push(row);
  const h = (rows.shift() || []).map(x => x.trim().toLowerCase());
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}
let _credits;
Lofi.credits = () => _credits ||= fetch('audio/credits.csv').then(r => r.ok ? r.text() : '').then(parseCSV).catch(() => []);

/* ---------- nav ---------- */
const NAV = [['Live Radio', 'index.html'], ['Chill Beats', 'index.html#playlists'], ['Timer', 'timer.html'], ['Cozy Room', 'room.html'], ['Community', 'community.html'], ['Store', 'store.html']];
const KNOWN = ['index', 'timer', 'room', 'community', 'store', 'credits'];
/* GitHub Pages also serves /timer (no .html) and /repo/ (no file name), so compare without extension. */
const pageName = () => (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
function bindNav() {
  const el = $('#nav'); if (!el) return;
  const here = pageName();
  el.innerHTML = '<a class="brand" href="index.html">Lofi Station</a><nav>' + NAV.map(([n, h]) => {
    const on = !h.includes('#') && h.replace(/\.html$/, '') === here;
    return `<a href="${h}"${on ? ' class="on" aria-current="page"' : ''}>${n}</a>`;
  }).join('') + '</nav>';
}

/* ---------- fake listener counter (cosmetic) ---------- */
function bindListeners() {
  const lc = $('#listeners'); if (!lc) return;
  let n = +LS.getRaw('listeners', 14208) || 14208;
  const show = () => lc.textContent = n.toLocaleString('en');
  show();
  Lofi.every(() => { n = Math.min(15500, Math.max(13000, n + Math.round(Math.random() * 20 - 9))); LS.setRaw('listeners', n); show(); }, 4000);
}

/* ---------- pomodoro: timestamp based, global (keeps ticking and chimes on any page) ---------- */
const M = { f: 25, s: 5, l: 15 };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const sessGet = () => { const s = LS.get('sess', null); return s && s.d === today() ? s.n | 0 : 0; };
let baseTitle = document.title;
let pm = (() => { const s = LS.get('pomo', null); return s && M[s.mode] ? { mode: s.mode, left: s.left | 0 || M[s.mode] * 60, end: +s.end || 0, running: !!s.running } : { mode: 'f', left: 1500, end: 0, running: false }; })();
const remain = () => pm.running ? Math.max(0, Math.ceil((pm.end - Date.now()) / 1000)) : pm.left;
const pSave = () => LS.set('pomo', pm);
function pd() {
  document.title = pm.running ? fmt(remain()) + ' · ' + baseTitle : baseTitle;
  const ck = $('#clock'); if (!ck) return;
  ck.textContent = fmt(remain());
  $('#start').textContent = pm.running ? 'Pause' : 'Start';
  $$('.mode').forEach(b => b.classList.toggle('on', b.dataset.m === pm.mode));
  const s = $('#sess'); if (s) s.textContent = sessGet();
}
function finish(silent) {
  pm.running = false;
  if (pm.mode === 'f') { const n = sessGet() + 1; LS.set('sess', { d: today(), n }); pm.mode = n % 4 === 0 ? 'l' : 's'; }   /* focus -> break (long after every 4th) */
  else pm.mode = 'f';
  pm.left = M[pm.mode] * 60; pSave();
  if (!silent && Lofi.audio) Lofi.audio.chime();
  pd();
}
if (pm.running && remain() <= 0) finish(true);   /* it ran out while the tab was closed */
setInterval(() => { if (pm.running) { if (remain() <= 0) finish(false); else pd(); } }, 500);
document.addEventListener('visibilitychange', pd);
function bindTimer() {
  if (!$('#clock')) { pd(); return; }
  $$('.mode').forEach(b => b.onclick = () => { pm = { mode: b.dataset.m, left: M[b.dataset.m] * 60, end: 0, running: false }; pSave(); pd(); });
  $('#start').onclick = () => {
    if (Lofi.audio) Lofi.audio.A();   /* a click is the gesture that lets the end-of-timer chime be heard */
    if (pm.running) { pm.left = remain(); pm.running = false; }
    else { pm.end = Date.now() + pm.left * 1000; pm.running = true; }
    pSave(); pd();
  };
  $('#reset').onclick = () => { pm.running = false; pm.left = M[pm.mode] * 60; pSave(); pd(); };
  pd();
}

/* ---------- community notes ---------- */
function bindNotes() {
  const nb = $('#board'); if (!nb) return;
  let N = LS.get('notes', ['Rain on the window, tea on the desk.']); if (!Array.isArray(N)) N = [];
  const r = () => { nb.innerHTML = N.map((t, i) => `<div class="note"><button data-d="${i}" aria-label="Delete note">×</button>${esc(t)}</div>`).join('') || '<p>No notes yet. Write the first one.</p>'; };
  const save = () => LS.set('notes', N);
  const add = () => { const v = $('#txt').value.trim(); if (!v) return; N.unshift(v.slice(0, 280)); save(); $('#txt').value = ''; r(); };
  r();
  $('#add').onclick = add;
  $('#txt').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(); };
  nb.onclick = e => { const b = e.target.closest('[data-d]'); if (b) { N.splice(+b.dataset.d, 1); save(); r(); } };
}

/* ---------- quick note ---------- */
function bindQuick() {
  const qn = $('#quick'); if (!qn) return;
  qn.value = LS.getRaw('quick', ''); qn.oninput = () => LS.setRaw('quick', qn.value);
}

/* ---------- session tasks ---------- */
function bindTasks() {
  const tl = $('#tasks'); if (!tl) return;
  let T = LS.get('tasks', []); if (!Array.isArray(T)) T = [];
  const r = () => { tl.innerHTML = T.map((t, i) => `<li><input type="checkbox" data-t="${i}" ${t[1] ? 'checked' : ''} aria-label="Done"> <span style="flex:1;${t[1] ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(t[0])}</span><button class="pill" data-x="${i}" aria-label="Delete task">×</button></li>`).join(''); LS.set('tasks', T); };
  const add = () => { const v = $('#task').value.trim(); if (v) { T.push([v.slice(0, 140), 0]); $('#task').value = ''; r(); } };
  r();
  $('#addt').onclick = add;
  $('#task').onkeydown = e => { if (e.key === 'Enter') add(); };
  tl.onchange = e => { const i = e.target.dataset.t; if (i != null && T[i]) { T[i][1] = +e.target.checked; r(); } };
  tl.onclick = e => { const b = e.target.closest('[data-x]'); if (b) { T.splice(+b.dataset.x, 1); r(); } };
}

/* ---------- lamp ---------- */
function bindLamp() {
  const lp = $('#lamp'); if (!lp) return;
  lp.onclick = () => { document.body.classList.toggle('dim'); lp.textContent = document.body.classList.contains('dim') ? 'Turn lamp on' : 'Turn lamp off'; };
}

/* ---------- credits page ---------- */
Lofi.page('credits', async () => {
  const box = $('#credits'); if (!box) return;
  const rows = await Lofi.credits(), shown = [];
  for (const r of rows) {
    const ok = await fetch(r.file, { method: 'HEAD' }).then(x => x.ok && !(x.headers.get('content-type') || '').toLowerCase().includes('text/html')).catch(() => false);
    if (ok) shown.push(r);
  }
  const groups = [['music/', 'Music'], ['ambience/', 'Ambience'], ['sfx/', 'Sound effects']];
  /* CC BY requires the credit line to be shown, so it is printed in full for those rows */
  let html = groups.map(([p, name]) => {
    const g = shown.filter(r => r.file.includes('/' + p));
    return g.length ? `<h2>${name}</h2><ul class="credits">${g.map(r => `<li><b>${esc(r.title)}</b> by ${esc(r.author)}<br><small>${esc(r.license)} · <a href="${esc(r.url)}" target="_blank" rel="noopener">source</a></small>${/\bBY\b/.test(r.license) ? `<br><small>${esc(r.attribution)}</small>` : ''}</li>`).join('')}</ul>` : '';
  }).join('');
  const yt = (Lofi.audio && Lofi.audio.ytTracks) || [];
  if (yt.length) html += `<h2>Chill Beats (YouTube)</h2><ul class="credits">${yt.map(t => `<li><b>${esc(t.title)}</b> by ${esc(t.artist)}<br><small>Played with the official YouTube player · <a href="${esc(t.url)}" target="_blank" rel="noopener">watch on YouTube</a></small></li>`).join('')}</ul>`;
  box.innerHTML = html || '<p>No audio credits yet.</p>';
});

/* ---------- boot: runs on first load and after every page swap ---------- */
async function boot() {
  noteScripts();
  bindNav(); bindListeners(); bindTimer(); bindNotes(); bindQuick(); bindTasks(); bindLamp();
  const fn = Lofi.pages[pageName()]; if (fn) fn();
  if (Lofi.audio) await Lofi.audio.bindPage();
}

/* ---------- navigation without reload ---------- */
let navToken = 0;
/* Remember scripts by address, not by whether their tag is still in the page: swapping pages removes the old tags,
   but the code they loaded is still running and must never be loaded a second time. */
const LOADED = new Set();
const noteScripts = () => $$('script[src]').forEach(s => LOADED.add(s.src));
function addScript(src) { LOADED.add(src); return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = res; document.body.appendChild(s); }); }
async function go(url, push) {
  const tok = ++navToken, u = new URL(url, location.href);
  let doc;
  try {
    const r = await fetch(u.pathname + u.search); if (!r.ok) throw 0;
    doc = new DOMParser().parseFromString(await r.text(), 'text/html'); if (!doc.body) throw 0;
  } catch (e) { location.href = u.href; return; }
  if (tok !== navToken) return;
  Lofi.timers.splice(0).forEach(clearInterval);
  if (push) history.pushState({}, '', u.href);
  /* stylesheets the new page needs */
  const have = new Set($$('link[rel=stylesheet]').map(l => l.href));
  await Promise.all($$('link[rel=stylesheet]', doc).filter(l => !have.has(l.href)).map(l => new Promise(res => { const n = l.cloneNode(); n.onload = n.onerror = res; document.head.appendChild(n); })));
  if (tok !== navToken) return;
  document.title = baseTitle = doc.title;
  const b = document.body;
  [...b.attributes].forEach(a => b.removeAttribute(a.name));
  [...doc.body.attributes].forEach(a => b.setAttribute(a.name, a.value));
  [...b.children].forEach(n => { if (!n.hasAttribute('data-keep')) n.remove(); });
  const keep = $('[data-keep]'), scripts = [];
  [...doc.body.childNodes].forEach(n => {
    if (n.nodeName === 'SCRIPT') scripts.push(n);
    else b.insertBefore(document.importNode(n, true), keep);
  });
  for (const s of scripts) {
    if (s.src) { if (!LOADED.has(new URL(s.getAttribute('src'), u).href)) await addScript(new URL(s.getAttribute('src'), u).href); }
    else { const n = document.createElement('script'); n.textContent = s.textContent; b.appendChild(n); n.remove(); }
  }
  if (u.hash && document.getElementById(u.hash.slice(1))) document.getElementById(u.hash.slice(1)).scrollIntoView(); else scrollTo(0, 0);
  await boot();
  const m = $('main'); if (m) { m.setAttribute('tabindex', '-1'); m.style.outline = 'none'; m.focus({ preventScroll: true }); }
}
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return;
  const name = (u.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
  if (!KNOWN.includes(name)) return;
  if (u.pathname === location.pathname && u.search === location.search) {      /* same page */
    if (u.hash) return;                                                          /* let the browser scroll to the anchor */
    e.preventDefault(); scrollTo({ top: 0, behavior: 'smooth' }); return;
  }
  e.preventDefault(); go(u.href, true);
});
addEventListener('popstate', () => go(location.href, false));

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
