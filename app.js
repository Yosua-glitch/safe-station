/* Lofi Station - shared logic for every page.
   Everything lives inside one function so it can never clash with page scripts. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const fmt = s => String(s / 60 | 0).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- storage (namespaced, never throws) ---------- */
/* Keys start with "lofi." because every repo on username.github.io shares one localStorage. */
const KEY = 'lofi.';
const LS = {
  get(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} },
  getRaw(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : v; } catch (e) { return d; } },
  setRaw(k, v) { try { localStorage.setItem(KEY + k, v); } catch (e) {} }
};

/* ---------- nav ---------- */
const PAGES = [['Live Radio', 'index.html'], ['Chill Beats', 'index.html#playlists'], ['Timer', 'timer.html'], ['Cozy Room', 'room.html'], ['Community', 'community.html'], ['Store', 'store.html']];
/* GitHub Pages also serves /timer (no .html) and /repo/ (no file name), so compare without extension. */
const here = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '');
const navEl = $('#nav');
if (navEl) navEl.innerHTML = '<a class="brand" href="index.html">Lofi Station</a><nav>' + PAGES.map(([n, h]) => {
  const on = !h.includes('#') && h.replace(/\.html$/, '') === here;
  return `<a href="${h}"${on ? ' class="on" aria-current="page"' : ''}>${n}</a>`;
}).join('') + '</nav>';

/* ---------- fake listener counter (cosmetic) ---------- */
const lc = $('#listeners');
if (lc) { let n = 14208; const show = () => lc.textContent = n.toLocaleString('en'); show(); setInterval(() => { n = Math.min(15500, Math.max(13000, n + Math.round(Math.random() * 20 - 9))); show(); }, 4000); }

/* ---------- audio engine ---------- */
let ctx, out, mus, bus, vol = Math.min(100, Math.max(0, +LS.getRaw('vol', 70) || 0));
const nodes = {};
function A() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC(); out = ctx.createGain(); out.connect(ctx.destination);
    mus = ctx.createGain(); mus.gain.value = vol / 100; mus.connect(out);
  }
  if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  return ctx;
}
/* ambience: looping filtered noise, one node per slider */
const CF = { rain: ['highpass', 1500, .5], cafe: ['bandpass', 650, .35], train: ['lowpass', 180, .7], vinyl: ['highpass', 7000, .12] };
function amb(k, v) {
  if (!A() || !CF[k]) return;
  if (!nodes[k]) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = b; s.loop = true; fl.type = CF[k][0]; fl.frequency.value = CF[k][1];
    s.connect(fl); fl.connect(g); g.connect(out); s.start(); nodes[k] = g;
  }
  nodes[k].gain.value = v / 100 * CF[k][2];
}
/* sliders show exactly what is saved (default 0 = silent), so the UI never lies about what you hear */
const ambSaved = () => LS.get('amb', {});
$$('[data-amb]').forEach(el => {
  const k = el.dataset.amb;
  el.value = ambSaved()[k] ?? 0;
  el.oninput = () => { const s = ambSaved(); s[k] = +el.value; LS.set('amb', s); amb(k, el.value); };
});
/* browsers block audio until a gesture, so saved ambience resumes on the first click/tap/key */
const resumeAmb = () => {
  removeEventListener('pointerdown', resumeAmb); removeEventListener('keydown', resumeAmb);
  if (!ctx) $$('[data-amb]').forEach(e => +e.value && amb(e.dataset.amb, e.value));
};
addEventListener('pointerdown', resumeAmb); addEventListener('keydown', resumeAmb);

/* ---------- generative music ---------- */
const TR = [['Rainy Alleyway', 'Lofi Coffee', 72, [57, 53, 55, 52]], ['Study Session', 'Lo-Fi Beats', 80, [60, 57, 53, 55]], ['Tokyo Night Tram', 'Chillhop', 68, [55, 52, 57, 53]], ['Cat Nap', 'Acoustic Lofi', 64, [53, 50, 52, 57]], ['Dreamy Sunset', 'Retro Tape', 76, [62, 59, 55, 57]]];
const DUR = 180;
let ti = (() => { try { const t = parseInt(sessionStorage.getItem(KEY + 'ti'), 10); return TR[t] ? t : 2; } catch (e) { return 2; } })();
let pos = 0, playing = false, tick, ct, ci = 0;
const hz = m => 440 * 2 ** ((m - 69) / 12);
function tone(m, t, d, v, type, dest) {
  const o = ctx.createOscillator(), g = ctx.createGain(), q = ctx.createBiquadFilter();
  o.type = type; o.frequency.value = hz(m); q.type = 'lowpass'; q.frequency.value = 950;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .25); g.gain.exponentialRampToValueAtTime(.001, t + d);
  o.connect(q); q.connect(g); g.connect(dest || bus || mus); o.start(t); o.stop(t + d + .1);
}
/* every play session gets its own bus, so Pause can silence notes that are already scheduled */
function newBus() { bus = ctx.createGain(); bus.connect(mus); }
function killBus() {
  if (!bus) return; const b = bus; bus = null;
  b.gain.cancelScheduledValues(ctx.currentTime); b.gain.setTargetAtTime(0, ctx.currentTime, .06);
  setTimeout(() => { try { b.disconnect(); } catch (e) {} }, 600);
}
function chord() {
  if (!bus) newBus();
  const n = ci++, r = TR[ti][3][n % 4], iv = n % 2 ? [0, 3, 7, 10] : [0, 4, 7, 11], t = ctx.currentTime, b = 60 / TR[ti][2];
  iv.forEach((i, k) => tone(r + i - (k ? 0 : 12), t, 3.4, .11, 'triangle'));
  [1, 2, 3].forEach(x => { if (Math.random() < .6) tone(r + 12 + [0, 3, 5, 7, 10][Math.random() * 5 | 0], t + x * b, 1.6, .07, 'sine'); });
}
const pl = $('#pl');
function draw() {
  if (!$('#np')) return;
  $('#np').textContent = TR[ti][0]; $('#tm').textContent = fmt(pos) + ' / ' + fmt(DUR); $('#seek').value = pos;
  $('#pp').textContent = playing ? '⏸' : '▶'; $('#pp').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  if (pl) pl.innerHTML = TR.map((t, i) => `<li class="${i === ti ? 'on' : ''}"><span class="n">0${i + 1}.</span><span class="t"><b>${t[0]}</b> · <small>${t[1]}</small></span><button class="pill" data-i="${i}">${i === ti && playing ? 'NOW PLAYING' : '▶ PLAY'}</button></li>`).join('');
}
function run() {
  clearInterval(ct); clearInterval(tick);
  if (!playing) { if (ctx) killBus(); return; }
  if (!A()) { playing = false; return; }
  chord(); ct = setInterval(chord, 240000 / TR[ti][2]);
  tick = setInterval(() => { if (++pos >= DUR) go(ti + 1); draw(); }, 1000);
}
function go(i) {
  ti = (i + TR.length) % TR.length; pos = 0; ci = 0;
  try { sessionStorage.setItem(KEY + 'ti', ti); } catch (e) {}
  if (ctx) killBus();
  playing = true; run(); draw();
}
if ($('#np')) {
  const sk = $('#seek'); sk.max = DUR; $('#vol').value = vol;
  draw();
  $('#pp').onclick = () => { playing = !playing; run(); draw(); };
  $('#prev').onclick = () => go(pos > 3 ? ti : ti - 1);   /* like a real player: restart first, then go back */
  $('#next').onclick = () => go(ti + 1);
  sk.oninput = e => { pos = +e.target.value; draw(); };
  $('#vol').oninput = e => { vol = +e.target.value; LS.setRaw('vol', vol); if (A()) mus.gain.value = vol / 100; };
  if (pl) pl.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const i = +b.dataset.i; if (i === ti && playing) { playing = false; run(); draw(); } else go(i); };
}

/* ---------- pomodoro (timestamp based, shared between pages) ---------- */
const M = { f: 25, s: 5, l: 15 };
const ck = $('#clock');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const sessGet = () => { const s = LS.get('sess', null); return s && s.d === today() ? s.n | 0 : 0; };
const baseTitle = document.title;
let pm = (() => { const s = LS.get('pomo', null); return s && M[s.mode] ? { mode: s.mode, left: s.left | 0 || M[s.mode] * 60, end: +s.end || 0, running: !!s.running } : { mode: 'f', left: 1500, end: 0, running: false }; })();
const remain = () => pm.running ? Math.max(0, Math.ceil((pm.end - Date.now()) / 1000)) : pm.left;
const pSave = () => LS.set('pomo', pm);
function chime() { try { if (!A()) return; [72, 76, 79].forEach((m, i) => tone(m, ctx.currentTime + i * .3, 1.5, .15, 'sine', out)); } catch (e) {} }
function pd() {
  if (!ck) return;
  const r = remain(); ck.textContent = fmt(r);
  document.title = pm.running ? fmt(r) + ' · ' + baseTitle : baseTitle;
  const st = $('#start'); st.textContent = pm.running ? 'Pause' : 'Start';
  $$('.mode').forEach(b => b.classList.toggle('on', b.dataset.m === pm.mode));
  const s = $('#sess'); if (s) s.textContent = sessGet();
}
function finish(silent) {
  pm.running = false;
  if (pm.mode === 'f') { const n = sessGet() + 1; LS.set('sess', { d: today(), n }); pm.mode = n % 4 === 0 ? 'l' : 's'; }   /* focus -> break (long after every 4th) */
  else pm.mode = 'f';
  pm.left = M[pm.mode] * 60; pSave(); if (!silent) chime(); pd();
}
if (ck) {
  if (pm.running && remain() <= 0) finish(true);   /* it ran out while you were on another page or the tab was closed */
  pd();
  setInterval(() => { if (pm.running) { if (remain() <= 0) finish(false); else pd(); } }, 500);
  document.addEventListener('visibilitychange', pd);
  $$('.mode').forEach(b => b.onclick = () => { pm = { mode: b.dataset.m, left: M[b.dataset.m] * 60, end: 0, running: false }; pSave(); pd(); });
  $('#start').onclick = () => {
    A();   /* a click is the gesture that lets the end-of-timer chime be heard */
    if (pm.running) { pm.left = remain(); pm.running = false; }
    else { pm.end = Date.now() + pm.left * 1000; pm.running = true; }
    pSave(); pd();
  };
  $('#reset').onclick = () => { pm.running = false; pm.left = M[pm.mode] * 60; pSave(); pd(); };
}

/* ---------- community notes ---------- */
const nb = $('#board');
if (nb) {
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
const qn = $('#quick');
if (qn) { qn.value = LS.getRaw('quick', ''); qn.oninput = () => LS.setRaw('quick', qn.value); }

/* ---------- session tasks ---------- */
const tl = $('#tasks');
if (tl) {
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
const lp = $('#lamp');
if (lp) lp.onclick = () => { document.body.classList.toggle('dim'); lp.textContent = document.body.classList.contains('dim') ? 'Turn lamp on' : 'Turn lamp off'; };
})();
