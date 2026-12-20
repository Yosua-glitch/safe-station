/* Lofi Station - audio engine.
   Loaded once. Because pages are swapped without a reload (see app.js), nothing in here
   is destroyed when you move between pages, so music and ambience keep playing.

   Sources, in order of preference:
   - Ambience: real recording in audio/ambience/  ->  built-in synthesis (only while the file is missing).
   - Music:    local files in audio/music/ + songs the visitor uploads  +  YouTube tracks (official IFrame player).
   YouTube is used for music only, one player at a time, always visible at 200px or more, as YouTube's rules require. */
(() => {
'use strict';
const { LS, $, $$, esc, fmt } = Lofi;
const AUDIO = 'audio/';

/* ---------- YouTube catalog (official IFrame embeds, music only) ---------- */
const YT_TRACKS = [
  { id: 'yt:fslL-sjPr5g', ytId: 'fslL-sjPr5g', title: 'Chill Background Music', artist: 'Settle', url: 'https://youtu.be/fslL-sjPr5g', kind: 'yt' },
  { id: 'yt:3C_KO2Fmqes', ytId: '3C_KO2Fmqes', title: 'Lofi Cat · Ambient Beats', artist: 'HITO', url: 'https://youtu.be/3C_KO2Fmqes', kind: 'yt' },
  { id: 'yt:gc7SIKLHhuY', ytId: 'gc7SIKLHhuY', title: 'Chill Lofi Hip Hop: 3-Minute Bliss', artist: 'ChillHop Oasis', url: 'https://youtu.be/gc7SIKLHhuY', kind: 'yt' },
  { id: 'yt:K5ldLDf_G6Q', ytId: 'K5ldLDf_G6Q', title: '3 Minute Timer Lofi', artist: 'Lofi Timer', url: 'https://youtu.be/K5ldLDf_G6Q', kind: 'yt' },
  { id: 'yt:aVP4fbI0UzY', ytId: 'aVP4fbI0UzY', title: 'Tranquility - Chill Lofi Music', artist: 'chill music', url: 'https://youtu.be/aVP4fbI0UzY', kind: 'yt' },
  { id: 'yt:JCz1iyabp9g', ytId: 'JCz1iyabp9g', title: 'The 1975 - About You', artist: 'Koala Kontrol', url: 'https://youtu.be/JCz1iyabp9g', kind: 'yt' }
];

/* ---------- ambience channels ---------- */
/* optional: the slider stays hidden until its file exists (a synthetic version would sound fake). */
const AMBS = {
  rain:      { label: 'Rain',          file: 'ambience/rain.mp3',      trim: 1 },
  cafe:      { label: 'Café chatter',  file: 'ambience/cafe.mp3',      trim: 1 },
  train:     { label: 'Train track',   file: 'ambience/train.mp3',     trim: 1 },
  vinyl:     { label: 'Vinyl crackle', file: 'ambience/vinyl.mp3',     trim: .9 },
  fireplace: { label: 'Fireplace',     file: 'ambience/fireplace.mp3', trim: .9 },
  crickets:  { label: 'Night crickets', file: 'ambience/crickets.mp3', trim: .85 },
  bird:      { label: 'Birdsong',      file: 'ambience/bird.mp3',      trim: .9, optional: true }
};
const BOOST = 2.2;                 /* bundled files are normalised to about -26 LUFS; this brings slider 100 near the music level */
const XF = 3;                      /* crossfade seconds at the loop point */
const clampVol = v => Math.max(0, Math.min(100, Math.round(+v || 0)));
const calcAmbGain = (k, v, real) => { const c = AMBS[k]; return c ? Math.pow(clampVol(v) / 100, 1.6) * c.trim * (real ? BOOST : 1) : 0; };

/* ---------- context + master chain ---------- */
let ctx, out, musGain, ambBus, sfxBus;
let vol = clampVol(LS.getRaw('vol', 70));
function A() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const lim = ctx.createDynamicsCompressor();          /* safety limiter: loud peaks can never clip */
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = .003; lim.release.value = .25;
    out = ctx.createGain(); out.connect(lim); lim.connect(ctx.destination);
    musGain = ctx.createGain(); musGain.gain.value = vol / 100; musGain.connect(out);
    ambBus = ctx.createGain(); ambBus.connect(out);
    sfxBus = ctx.createGain(); sfxBus.connect(out);
    music.hook();
  }
  if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  return ctx;
}
/* does a file exist on the server? (cached). A dev server may answer 200 + HTML for a missing path, so HTML does not count. */
const _ex = {};
const exists = url => _ex[url] ||= fetch(url, { method: 'HEAD' }).then(r => r.ok && !(r.headers.get('content-type') || '').toLowerCase().includes('text/html')).catch(() => false);

/* ---------- ambience: looping recording with equal-power crossfade ---------- */
const curve = up => { const c = new Float32Array(64); for (let i = 0; i < 64; i++) { const x = i / 63 * Math.PI / 2; c[i] = up ? Math.sin(x) : Math.cos(x); } return c; };
const CIN = curve(true), COUT = curve(false);
function ramp(p, c, t) {
  try { p.cancelScheduledValues(t); p.setValueCurveAtTime(c, t, XF); }
  catch (e) { p.cancelScheduledValues(t); p.linearRampToValueAtTime(c === CIN ? 1 : 0, t + XF); }
}
function loopPlayer(url, onFail) {
  const g = ctx.createGain(); g.gain.value = 0; g.connect(ambBus);
  const els = [0, 1].map(() => {
    const a = new Audio(); a.src = url; a.preload = 'auto';
    const eg = ctx.createGain(); eg.gain.value = 0;
    ctx.createMediaElementSource(a).connect(eg); eg.connect(g);
    return { a, eg };
  });
  let cur = 0, running = false, timer = 0, stopT = 0, failed = false, swapping = false;
  function swap() {
    if (!running || swapping) return;
    swapping = true;
    const o = els[cur], n = els[1 - cur], t = ctx.currentTime;
    try { n.a.currentTime = 0; } catch (e) {}
    const p = n.a.play(); if (p && p.catch) p.catch(() => {});
    ramp(n.eg.gain, CIN, t); ramp(o.eg.gain, COUT, t);
    cur = 1 - cur;
    setTimeout(() => { swapping = false; if (o !== els[cur]) o.a.pause(); }, XF * 1000 + 250);
  }
  const check = () => { const e = els[cur], d = e.a.duration; if (d > XF * 2 + 1 && e.a.currentTime >= d - XF) swap(); };
  els.forEach(e => {
    e.a.onended = () => { if (running && e === els[cur]) swap(); };    /* safety net */
    e.a.onerror = () => {
      if (failed) return;
      failed = true; running = false; clearInterval(timer);
      els.forEach(x => { try { x.a.pause(); } catch (err) {} });
      if (typeof onFail === 'function') onFail();
    };
  });
  return {
    g, real: true, kind: 'local',
    setVolume(v) { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(calcAmbGain(this.key, v, true), ctx.currentTime, .12); },
    start() {
      clearTimeout(stopT);
      if (running || failed) return;
      running = true;
      const e = els[cur], t = ctx.currentTime;
      e.eg.gain.cancelScheduledValues(t); e.eg.gain.setValueAtTime(1, t);
      const p = e.a.play(); if (p && p.catch) p.catch(() => { running = false; });   /* retried on the next slider move or gesture */
      clearInterval(timer); timer = setInterval(check, 250);
    },
    stopSoon() {
      clearTimeout(stopT);
      stopT = setTimeout(() => { running = false; clearInterval(timer); els.forEach(e => e.a.pause()); }, 1500);
    },
    destroy() {
      running = false; clearTimeout(stopT); clearInterval(timer);
      els.forEach(e => { try { e.a.pause(); e.a.removeAttribute('src'); e.a.load(); } catch (err) {} });
      try { g.disconnect(); } catch (err) {}
    }
  };
}

/* ---------- built-in Web Audio synth fallback for ALL 7 ambience channels ---------- */
function noiseBuffer(seconds, mode) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
  if (mode === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.05;
      b6 = w * 0.115926;
    }
  } else if (mode === 'vinyl') {
    for (let i = 0; i < len; i++) {
      let s = (Math.random() * 2 - 1) * 0.015;
      if (Math.random() < 0.0012) s += (Math.random() * 2 - 1) * (0.25 + Math.random() * 0.45);
      d[i] = s;
    }
  } else {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return b;
}

function synthPlayer(k) {
  const g = ctx.createGain(); g.gain.value = 0; g.connect(ambBus);
  const srcs = [];
  const timers = [];
  let running = false;
  let baseMult = 0.45;

  const mkLoop = (buf, type, freq, gainVal, q) => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    if (q) f.Q.value = q;
    const sg = ctx.createGain(); sg.gain.value = gainVal;
    s.connect(f); f.connect(sg); sg.connect(g);
    srcs.push(s);
    return { s, f, sg };
  };

  if (k === 'rain') {
    baseMult = 0.55;
    mkLoop(noiseBuffer(4, 'pink'), 'bandpass', 1400, 0.85, 0.5);
    mkLoop(noiseBuffer(4, 'white'), 'highpass', 3200, 0.12);
  } else if (k === 'cafe') {
    baseMult = 0.5;
    mkLoop(noiseBuffer(5, 'pink'), 'bandpass', 580, 0.9, 0.9);
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 260, 0.35);
  } else if (k === 'train') {
    baseMult = 0.7;
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 190, 1.0);
    timers.push(setInterval(() => {
      if (!running) return;
      const t = ctx.currentTime;
      [0, 0.18, 0.62, 0.80].forEach(dt => {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(72, t + dt); o.frequency.exponentialRampToValueAtTime(42, t + dt + 0.08);
        og.gain.setValueAtTime(0.001, t + dt); og.gain.linearRampToValueAtTime(0.14, t + dt + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.11);
        o.connect(og); og.connect(g); o.start(t + dt); o.stop(t + dt + 0.12);
      });
    }, 1450));
  } else if (k === 'vinyl') {
    baseMult = 0.65;
    mkLoop(noiseBuffer(6, 'vinyl'), 'highpass', 900, 1.0);
    mkLoop(noiseBuffer(4, 'pink'), 'bandpass', 2200, 0.12, 0.8);
  } else if (k === 'fireplace') {
    baseMult = 0.6;
    mkLoop(noiseBuffer(5, 'pink'), 'lowpass', 280, 0.85);
    timers.push(setInterval(() => {
      if (!running || Math.random() > 0.65) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = noiseBuffer(0.05, 'white');
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200 + Math.random() * 2400; f.Q.value = 2;
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.18 + Math.random() * 0.25, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.03);
      s.connect(f); f.connect(sg); sg.connect(g); s.start(t); s.stop(t + 0.06);
    }, 180));
  } else if (k === 'crickets') {
    baseMult = 0.4;
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 4150;
    const cg = ctx.createGain(); cg.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 14;
    const lg = ctx.createGain(); lg.gain.value = 0.08;
    osc.connect(cg); cg.connect(g);
    lfo.connect(lg); lg.connect(cg.gain);
    srcs.push(osc, lfo);
    timers.push(setInterval(() => {
      if (!running) return;
      const t = ctx.currentTime;
      cg.gain.setTargetAtTime(0.18, t, 0.06);
      cg.gain.setTargetAtTime(0.0, t + 0.45, 0.08);
    }, 1350));
  } else if (k === 'bird') {
    baseMult = 0.4;
    timers.push(setInterval(() => {
      if (!running || Math.random() > 0.55) return;
      const base = 2100 + Math.random() * 1400;
      const t = ctx.currentTime;
      [0, 0.16, 0.34].slice(0, 1 + (Math.random() * 3 | 0)).forEach(dt => {
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(base, t + dt);
        o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.25), t + dt + 0.07);
        o.frequency.exponentialRampToValueAtTime(base * 0.92, t + dt + 0.13);
        og.gain.setValueAtTime(0.001, t + dt);
        og.gain.linearRampToValueAtTime(0.14, t + dt + 0.02);
        og.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.14);
        o.connect(og); og.connect(g); o.start(t + dt); o.stop(t + dt + 0.15);
      });
    }, 1800));
  } else {
    mkLoop(noiseBuffer(4, 'pink'), 'lowpass', 800, 0.5);
  }

  let started = false;
  return {
    g, real: false, kind: 'synth',
    setVolume(v) {
      const target = calcAmbGain(k, v, false) * baseMult;
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setTargetAtTime(target, ctx.currentTime, 0.12);
    },
    start() {
      running = true;
      if (!started) {
        started = true;
        srcs.forEach(s => { try { s.start(); } catch (e) {} });
      }
    },
    stopSoon() { running = false; },
    destroy() {
      running = false;
      timers.forEach(clearInterval);
      srcs.forEach(s => { try { s.stop(); } catch (e) {} });
      try { g.disconnect(); } catch (e) {}
    }
  };
}

/* ---------- ambience orchestration (local recording first, synthesis only while the file is missing) ---------- */
const levels = (() => { const s = LS.get('amb', {}); return s && typeof s === 'object' && !Array.isArray(s) ? s : {}; })();
const nodes = {};       /* key -> Promise of a player */
function build(k) {
  const cfg = AMBS[k];
  return exists(AUDIO + cfg.file).then(ok => {
    if (ok) { const p = loopPlayer(AUDIO + cfg.file, () => fallback(k)); p.key = k; return p; }
    return cfg.optional ? null : synthPlayer(k);
  });
}
function fallback(k) {                      /* the file exists but cannot be decoded */
  if (AMBS[k].optional) return;
  const sp = synthPlayer(k); nodes[k] = Promise.resolve(sp);
  if (levels[k] > 0) { sp.setVolume(levels[k]); sp.start(); }
}
async function setAmb(k, v, save = true) {
  if (!AMBS[k]) return;
  v = clampVol(v); levels[k] = v; if (save) LS.set('amb', levels);
  if (!A()) return;
  if (!nodes[k]) { if (v <= 0) return; nodes[k] = build(k); }
  const p = await nodes[k]; if (!p) return;
  p.setVolume(levels[k]);
  if (levels[k] > 0) p.start(); else p.stopSoon();
}
const ambOff = () => Object.keys(AMBS).forEach(k => setAmb(k, 0));
/* browsers block audio until a gesture, so saved ambience comes back on the first click, tap or key */
let restored = false;
function restore() {
  if (restored) return; restored = true;
  removeEventListener('pointerdown', restore); removeEventListener('keydown', restore);
  Object.keys(levels).forEach(k => levels[k] > 0 && setAmb(k, levels[k], false));
}
addEventListener('pointerdown', restore); addEventListener('keydown', restore);

/* ---------- sound effects (store) ---------- */
const sfxBuf = {};
function sfx(name, o = {}) {
  if (!A()) return 0;
  const t0 = performance.now();
  const p = sfxBuf[name] ||= fetch(AUDIO + 'sfx/' + name + '.mp3').then(r => {
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    return r.ok && !ct.includes('text/html') ? r.arrayBuffer() : Promise.reject();
  }).then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej))).catch(() => null);
  p.then(buf => {
    if (!buf) return;
    const lat = (performance.now() - t0) / 1000;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf; s.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - .5) * .06);
    g.gain.value = o.vol == null ? 1 : o.vol; s.connect(g); g.connect(sfxBus);
    s.start(ctx.currentTime + Math.max(0, (o.delay || 0) - lat));
  });
  return 1;
}

/* soft three-note chime for the Pomodoro */
function chime() {
  if (!A()) return;
  [72, 76, 79].forEach((m, i) => {
    const t = ctx.currentTime + i * .3, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 440 * 2 ** ((m - 69) / 12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.15, t + .05); g.gain.exponentialRampToValueAtTime(.001, t + 1.5);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.6);
  });
}

/* ---------- user songs live in IndexedDB (localStorage is far too small) ---------- */
const idb = {
  mem: [], n: 0,
  open() { return this.p ||= new Promise(res => { try { const r = indexedDB.open('lofi-station', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id', autoIncrement: true }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }); },
  async tx(mode, fn) { const db = await this.open(); if (!db) return undefined; return new Promise((res, rej) => { const t = db.transaction('songs', mode), q = fn(t.objectStore('songs')); t.oncomplete = () => res(q && q.result); t.onerror = t.onabort = () => rej(t.error); }); },
  async all() { const r = await this.tx('readonly', s => s.getAll()).catch(() => []); return r === undefined ? this.mem.slice() : r; },
  async add(rec) { const r = await this.tx('readwrite', s => s.add(rec)); if (r === undefined) { rec.id = ++this.n; this.mem.push(rec); return rec.id; } return r; },
  async del(id) { const r = await this.tx('readwrite', s => s.delete(id)).catch(() => {}); if (r === undefined) this.mem = this.mem.filter(x => x.id !== id); },
  async clear() { const r = await this.tx('readwrite', s => s.clear()).catch(() => {}); if (r === undefined) this.mem = []; }
};

/* ---------- YouTube music (one official IFrame player, always visible, 200px or taller) ---------- */
/* ---------- persistent YouTube IFrame Player API dock ---------- */
let ytApiPromise = null;
function loadYtApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => reject(new Error('YouTube API timed out')), 12000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (typeof prev === 'function') try { prev(); } catch (e) {}
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { clearTimeout(timer); reject(new Error('YouTube API blocked')); };
    document.head.appendChild(s);
  });
  ytApiPromise.catch(() => { ytApiPromise = null; });
  return ytApiPromise;
}

const dock = {
  el: null,
  ensure() {
    if (this.el && document.body.contains(this.el)) return this.el;
    const e = document.createElement('aside');
    e.id = 'yt-dock'; e.setAttribute('data-keep', ''); e.setAttribute('aria-label', 'YouTube player');
    e.innerHTML = '<div class="yt-dock-head"><span><b>YouTube</b> <small id="yt-dock-title"></small></span><button type="button" id="yt-dock-close" aria-label="Stop and close the YouTube player">×</button></div><div class="yt-slot-frame"><div id="yt-frame-music"></div></div>';
    document.body.appendChild(e); this.el = e;
    $('#yt-dock-close', e).onclick = () => music.closeYt();
    return e;
  },
  title(t) { this.ensure(); $('#yt-dock-title', this.el).textContent = t; },
  remove() { if (this.el) { this.el.remove(); this.el = null; } }
};
const ytMusic = {
  player: null, ready: false, loading: false, state: -1, curId: '', pollTimer: 0, gen: 0,
  async ensure(ytId, title) {
    this.curId = ytId; dock.title(title);
    if (this.player && this.ready) {
      try { this.player.loadVideoById(ytId); this.player.setVolume(vol); this.player.unMute(); } catch (e) {}
      this.startPoll(); return;
    }
    if (this.loading) return;                       /* the pending onReady will load this.curId */
    this.loading = true;
    const gen = ++this.gen;
    try {
      const YT = await loadYtApi();
      if (gen !== this.gen) return;                  /* the visitor moved on while the API was loading */
      dock.ensure();
      await new Promise(res => {
        this.player = new YT.Player('yt-frame-music', {
          width: '100%', height: '100%', videoId: this.curId,
          playerVars: { autoplay: 1, controls: 1, rel: 0, playsinline: 1, origin: location.protocol === 'https:' ? location.origin : undefined },
          events: {
            onReady: () => {
              if (gen !== this.gen) { res(); return; }
              this.ready = true; this.loading = false;
              try { this.player.setVolume(vol); this.player.unMute(); this.player.playVideo(); } catch (e) {}
              this.startPoll(); music.draw(); res();
            },
            onStateChange: e => { if (gen !== this.gen) return; this.state = e.data; if (e.data === 0) music.next(); music.draw(); },
            onError: () => {
              if (gen !== this.gen) { res(); return; }
              this.loading = false;
              music.msg = 'Could not play "' + (music.cur ? music.cur.title : 'this YouTube track') + '" (removed or embedding disabled). Skipping.';
              music.failed++;
              if (music.failed < music.list.length) music.next(); else { music.failed = 0; music.draw(); }
              res();
            }
          }
        });
      });
    } catch (e) {
      if (gen !== this.gen) return;
      this.loading = false; this.stop();
      music.msg = 'YouTube could not load (no internet, or blocked by an ad blocker). Local and uploaded songs still work.'; music.draw();
    }
  },
  pause() { if (this.player && this.ready) try { this.player.pauseVideo(); } catch (e) {} },
  resume() { if (this.player && this.ready) try { this.player.setVolume(vol); this.player.unMute(); this.player.playVideo(); } catch (e) {} },
  stop() {
    this.gen++; clearInterval(this.pollTimer);
    if (this.player) try { this.player.destroy(); } catch (e) {}
    this.player = null; this.ready = false; this.loading = false; this.state = -1;
    dock.remove();
  },
  setVolume(v) { if (this.player && this.ready) try { this.player.setVolume(v); if (v > 0) this.player.unMute(); } catch (e) {} },
  seek(s) { if (this.player && this.ready) try { this.player.seekTo(s, true); } catch (e) {} },
  currentTime() { if (this.player && this.ready) try { return this.player.getCurrentTime() || 0; } catch (e) {} return 0; },
  duration() { if (this.player && this.ready) try { return this.player.getDuration() || 0; } catch (e) {} return 0; },
  isPlaying() { return this.state === 1 || this.state === 3; },
  startPoll() { clearInterval(this.pollTimer); this.pollTimer = setInterval(() => { if (music.cur && music.cur.kind === 'yt') music.time(); }, 500); }
};

/* ---------- music player: YouTube + local files + uploads ---------- */
const MAX_BYTES = 150 * 1024 * 1024, MAX_SONGS = 30;
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm|mp4|m4v|mov|ogv|3gp)$/i, VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|3gp)$/i;
const cleanTitle = t => t.replace(/\s*\([^)]*\)\s*$/, '').trim() || t;
const fmtSize = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const music = {
  a: new Audio(), list: [], i: -1, loaded: null, loadedUrl: '', msg: '', dragging: false, failed: 0,
  hook() { if (this.hooked) return; this.hooked = true; ctx.createMediaElementSource(this.a).connect(musGain); },
  get cur() { return this.list[this.i]; },
  async load(force) {
    if (this.loaded && !force) return this.loaded;
    return this.loaded = (async () => {
      const hidden = LS.get('hidden', []);
      const ytDefs = YT_TRACKS.filter(t => !hidden.includes(t.id)).map(t => ({ ...t }));
      const rows = await Lofi.credits(), localDefs = [];
      for (const r of rows) {
        if (!r.file.startsWith(AUDIO + 'music/') || hidden.includes(r.file)) continue;
        if (await exists(r.file)) localDefs.push({ id: r.file, title: cleanTitle(r.title), artist: r.author, url: r.file, kind: 'local', user: false });
      }
      const users = (await idb.all()).sort((x, y) => x.id - y.id).map(s => ({ id: 'u' + s.id, key: s.id, title: s.name, artist: 'Your song', blob: s.blob, size: s.blob ? s.blob.size : 0, kind: 'local', user: true }));
      const keep = this.cur && this.cur.id;
      this.list = localDefs.concat(ytDefs, users);          /* local files first: they work offline and never get blocked */
      this.i = keep ? this.list.findIndex(t => t.id === keep) : -1;
      if (this.i < 0) { const id = (() => { try { return sessionStorage.getItem('lofi.track'); } catch (e) { return null; } })(); this.i = id ? this.list.findIndex(t => t.id === id) : -1; }
    })();
  },
  play(i) {
    if (!this.list.length || !A()) return;
    this.i = (i + this.list.length) % this.list.length;
    const t = this.cur;
    try { sessionStorage.setItem('lofi.track', t.id); } catch (e) {}
    this.msg = '';
    if (this.loadedUrl.startsWith('blob:')) { URL.revokeObjectURL(this.loadedUrl); this.loadedUrl = ''; }
    if (t.kind === 'yt') {
      this.a.pause(); this.a.removeAttribute('src'); this.a.load();
      ytMusic.ensure(t.ytId, t.title);
    } else {
      ytMusic.stop();
      this.loadedUrl = t.user ? URL.createObjectURL(t.blob) : t.url;
      this.a.src = this.loadedUrl; this.a.play().catch(() => {});
    }
    this.meta(); this.draw();
  },
  toggle() {
    if (!this.list.length || !A()) return;
    const t = this.cur;
    if (!t) return this.play(0);
    if (t.kind === 'yt') {
      if (!ytMusic.player) return this.play(this.i);
      if (ytMusic.isPlaying()) ytMusic.pause(); else ytMusic.resume();
      this.draw();
    } else {
      if (!this.a.src) return this.play(this.i);
      this.a.paused ? this.a.play().catch(() => {}) : this.a.pause();
    }
  },
  next() { this.play(this.i + 1); },
  prev() { const pos = this.cur && this.cur.kind === 'yt' ? ytMusic.currentTime() : this.a.currentTime; this.play(pos > 3 ? this.i : this.i - 1); },
  playing() { const t = this.cur; if (!t) return false; return t.kind === 'yt' ? ytMusic.isPlaying() : (!!this.a.src && !this.a.paused); },
  closeYt() { ytMusic.stop(); this.msg = 'YouTube player closed.'; this.draw(); },
  meta() {
    const t = this.cur; if (!t || !('mediaSession' in navigator) || !window.MediaMetadata) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: 'Lofi Station' });
  },
  async addFiles(files) {
    const ok = [], bad = [];
    let n = (await idb.all()).length;
    for (const f of files) {
      if (!(f.type.startsWith('audio/') || f.type.startsWith('video/') || AUDIO_EXT.test(f.name))) { bad.push(f.name + ' (not an audio or video file)'); continue; }
      if (f.size > MAX_BYTES) { bad.push(f.name + ' (over ' + fmtSize(MAX_BYTES) + ')'); continue; }
      if (n >= MAX_SONGS) { bad.push(f.name + ' (limit of ' + MAX_SONGS + ' songs)'); continue; }
      const pl = await canPlay(f);
      if (pl === 'noaudio') { bad.push(f.name + ' (no audio track)'); continue; }
      if (!pl) { bad.push(f.name + " (this browser can't play it)"); continue; }
      try { await idb.add({ name: f.name.replace(/\.[^.]+$/, ''), type: f.type, blob: f, added: Date.now() }); ok.push(f.name); n++; }
      catch (e) { bad.push(f.name + ' (browser storage is full)'); }
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    this.msg = (ok.length ? 'Added ' + ok.length + (ok.length > 1 ? ' songs. ' : ' song. ') : '') + (bad.length ? 'Skipped: ' + bad.join('; ') + '.' : '');
    await this.load(true); this.draw();
  },
  async remove(i) {
    const t = this.list[i]; if (!t) return;
    const wasCur = i === this.i, wasPlaying = this.playing();
    if (t.user) await idb.del(t.key); else LS.set('hidden', LS.get('hidden', []).concat(t.id));
    if (wasCur) {
      ytMusic.stop(); this.a.pause(); this.a.removeAttribute('src'); this.a.load();
      if (this.loadedUrl.startsWith('blob:')) URL.revokeObjectURL(this.loadedUrl);
      this.loadedUrl = ''; this.i = -1;
    }
    const keep = wasCur ? null : this.cur && this.cur.id;
    await this.load(true);
    if (keep) this.i = this.list.findIndex(x => x.id === keep);
    this.msg = 'Removed "' + t.title + '".';
    if (wasCur && wasPlaying && this.list.length) this.play(Math.min(i, this.list.length - 1));
    this.draw();
  },
  async reset() {
    ytMusic.stop(); this.a.pause(); this.a.removeAttribute('src'); this.a.load(); this.loadedUrl = ''; this.i = -1;
    try { sessionStorage.removeItem('lofi.track'); } catch (e) {}
    await idb.clear(); LS.set('hidden', []);
    vol = 70; LS.setRaw('vol', 70); if (musGain) musGain.gain.value = .7;
    Object.keys(AMBS).forEach(k => levels[k] = 0); LS.set('amb', levels); ambOff();
    await this.load(true);
    this.msg = 'Everything is back to default: your songs are removed, removed songs are restored, volume and ambience are reset.';
    bindAmbience(); const vs = $('#vol'); if (vs) vs.value = vol; this.draw();
  },
  /* ----- UI (only touches elements that exist on the current page) ----- */
  draw() {
    const t = this.cur, pl = $('#pl');
    if ($('#np')) {
      $('#np').textContent = t ? t.title : (this.list.length ? 'Pick a song' : 'No songs yet');
      $('#pp').textContent = this.playing() ? '⏸' : '▶'; $('#pp').setAttribute('aria-label', this.playing() ? 'Pause' : 'Play');
      this.time();
    }
    if (pl) {
      pl.innerHTML = this.list.length ? this.list.map((s, i) => {
        const tag = s.kind === 'yt' ? ' <span class="src-tag">YouTube</span>' : (s.user ? ' <span class="src-tag">' + fmtSize(s.size) + '</span>' : '');
        return `<li class="${i === this.i ? 'on' : ''}${s.kind === 'yt' ? ' yt' : ''}"><span class="n">${String(i + 1).padStart(2, '0')}.</span><span class="t"><b>${esc(s.title)}</b> · <small>${esc(s.artist)}</small>${tag}</span><button class="pill" data-i="${i}">${i === this.i && this.playing() ? 'NOW PLAYING' : '▶ PLAY'}</button><button class="pill" data-x="${i}" aria-label="Remove ${esc(s.title)}" title="Remove">×</button></li>`;
      }).join('') : '<li class="empty"><span class="t">No songs yet. Add your own with the button below.</span></li>';
    }
    const m = $('#songmsg'); if (m) m.textContent = this.msg;
    this.usage(); mini.draw();
  },
  async usage() {
    const u = $('#songusage'); if (!u) return;
    const mine = this.list.filter(s => s.user), used = mine.reduce((a, s) => a + s.size, 0);
    let quota = 0; try { quota = ((await navigator.storage.estimate()) || {}).quota || 0; } catch (e) {}
    if (!$('#songusage')) return;
    u.textContent = (mine.length ? 'Your uploads: ' + mine.length + (mine.length > 1 ? ' songs' : ' song') + ', ' + fmtSize(used) + ' used' + (quota ? ' of about ' + fmtSize(quota) + ' this browser allows' : '') + '. ' : '') + 'Audio or video files work, up to ' + fmtSize(MAX_BYTES) + ' each and ' + MAX_SONGS + ' songs.';
  },
  time() {
    if (!$('#tm')) return;
    const isYt = this.cur && this.cur.kind === 'yt';
    const d = isYt ? ytMusic.duration() : (isFinite(this.a.duration) ? this.a.duration : 0);
    const c = isYt ? ytMusic.currentTime() : (this.a.currentTime || 0);
    $('#tm').textContent = fmt(c) + ' / ' + fmt(d);
    const sk = $('#seek'); if (sk && !this.dragging) { sk.max = Math.max(1, Math.floor(d)); sk.value = Math.floor(c); }
  }
};
/* Can this browser play the file, and does it really have sound? (video files are accepted for their audio track) */
function canPlay(file) {
  return new Promise(res => {
    const vid = file.type.startsWith('video/') || VIDEO_EXT.test(file.name);
    const a = document.createElement(vid ? 'video' : 'audio'), u = URL.createObjectURL(file); let done = false;
    const end = v => { if (done) return; done = true; try { a.removeAttribute('src'); a.load(); } catch (e) {} URL.revokeObjectURL(u); res(v); };
    a.preload = 'metadata'; a.muted = true;
    a.onloadedmetadata = () => {
      if (!(a.duration > 0) || !isFinite(a.duration)) return end(false);
      const none = a.mozHasAudio === false || (a.audioTracks && a.audioTracks.length === 0);
      end(none ? 'noaudio' : true);
    };
    a.onerror = () => end(false); setTimeout(() => end(false), 10000); a.src = u;
  });
}
{ const a = music.a; a.preload = 'none';
  a.addEventListener('ended', () => music.next());
  a.addEventListener('timeupdate', () => music.time());
  a.addEventListener('loadedmetadata', () => music.time());
  ['play', 'pause'].forEach(ev => a.addEventListener(ev, () => music.draw()));
  a.addEventListener('error', () => {      /* a broken file is skipped, but never loop forever if all are broken */
    if (!a.src) return;
    music.failed++; music.msg = 'Could not play "' + (music.cur ? music.cur.title : 'this song') + '". Skipping.';
    if (music.failed < music.list.length) music.next(); else { music.failed = 0; music.draw(); }
  });
  a.addEventListener('playing', () => { music.failed = 0; });
  if ('mediaSession' in navigator) {
    [['play', () => music.toggle()], ['pause', () => music.toggle()], ['previoustrack', () => music.prev()], ['nexttrack', () => music.next()]].forEach(([n, f]) => { try { navigator.mediaSession.setActionHandler(n, f); } catch (e) {} });
  }
}

/* ---------- mini player (so local music can be paused from any page; YouTube has its own visible player) ---------- */
const mini = {
  el() {
    let e = $('#mini');
    if (!e) { e = document.createElement('div'); e.id = 'mini'; e.setAttribute('data-keep', ''); e.hidden = true; e.innerHTML = '<button id="mini-pp" aria-label="Play or pause"></button><span id="mini-t"></span>'; document.body.appendChild(e); $('#mini-pp').onclick = () => music.toggle(); }
    return e;
  },
  draw() {
    const e = this.el(), t = music.cur;
    e.hidden = !!$('#np') || !t || t.kind === 'yt' || !music.a.src;
    if (!e.hidden) { $('#mini-pp').textContent = music.playing() ? '⏸' : '▶'; $('#mini-t').textContent = t.title; }
  }
};

/* ---------- per-page wiring (runs on first load and after every page swap) ---------- */
function bindAmbience() {
  $$('[data-amb]').forEach(el => {
    const k = el.dataset.amb, cfg = AMBS[k];
    el.value = levels[k] || 0;
    el.oninput = () => setAmb(k, el.value);
    if (cfg && cfg.optional) { const row = el.closest('label') || el; row.hidden = true; exists(AUDIO + cfg.file).then(ok => { row.hidden = !ok; }); }
  });
}
async function bindPage() {
  bindAmbience();
  const vs = $('#vol');
  if (vs) { vs.value = vol; vs.oninput = () => { vol = clampVol(vs.value); LS.setRaw('vol', vol); if (A()) musGain.gain.value = vol / 100; ytMusic.setVolume(vol); }; }
  if ($('#np')) {
    $('#pp').onclick = () => music.toggle();
    $('#prev').onclick = () => music.prev();
    $('#next').onclick = () => music.next();
    const sk = $('#seek');
    sk.oninput = () => { music.dragging = true; $('#tm').textContent = fmt(+sk.value) + ' / ' + fmt(+sk.max); };
    sk.onchange = () => {
      const target = +sk.value;
      if (music.cur && music.cur.kind === 'yt') ytMusic.seek(target); else if (music.a.src) music.a.currentTime = target;
      music.dragging = false;
    };
    $('#pl').onclick = e => {
      const p = e.target.closest('[data-i]'), x = e.target.closest('[data-x]');
      if (p) {
        const i = +p.dataset.i, active = music.cur && (music.cur.kind === 'yt' ? !!ytMusic.player : !!music.a.src);
        if (i === music.i && active) music.toggle(); else music.play(i);
      }
      if (x) music.remove(+x.dataset.x);
    };
    const f = $('#songfile');
    $('#addsong').onclick = () => f.click();
    f.onchange = async () => { const files = [...f.files]; f.value = ''; if (files.length) { music.msg = 'Adding…'; music.draw(); await music.addFiles(files); } };
    $('#resetall').onclick = () => { if (confirm('Reset to default?\n\n- your uploaded songs are deleted\n- songs you removed come back\n- volume and ambience go back to default')) music.reset(); };
  }
  await music.load();
  music.draw();
}
Lofi.audio = { A, setAmb, sfx, chime, music, bindPage, isPlaying: () => music.playing(), ytTracks: YT_TRACKS };
})();
