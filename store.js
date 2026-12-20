/* Lofi Store: order something, it lands on your shelf, tap it to play with it. No prices, no cart. */
(() => {
'use strict';
const { $, LS, esc } = Lofi;
const A = () => Lofi.audio;

/* b = how far (in % of the picture height) the art is lowered so its bottom rests on the shelf board */
const P = [
  { name: 'Rain Tape Vol. 1', desc: 'Cassette', kind: 'cassette', b: 15, dur: 1700,
    land: ['wood', { vol: .5, rate: 1.15 }], act: ['cassette', { vol: .9 }],
    svg: '<svg viewBox="0 0 200 120"><g class="body"><rect x="40" y="26" width="120" height="76" rx="8" fill="#d8a06a"/><rect x="56" y="40" width="88" height="30" rx="4" fill="#2a1c34"/><g class="reel"><circle cx="80" cy="55" r="9" fill="#d8a06a"/><path d="M80 48v14M73 55h14" stroke="#2a1c34" stroke-width="2.4"/></g><g class="reel"><circle cx="120" cy="55" r="9" fill="#d8a06a"/><path d="M120 48v14M113 55h14" stroke="#2a1c34" stroke-width="2.4"/></g></g></svg>' },
  { name: 'Midnight Vinyl', desc: '12" record', kind: 'vinyl', b: 10, dur: 2500,
    land: ['wood', { vol: .55, rate: .9 }], act: ['vinyl-drop', { vol: .9 }],
    svg: '<svg viewBox="0 0 200 120"><g class="disc"><circle cx="100" cy="60" r="48" fill="#15101c"/><circle cx="100" cy="60" r="39" fill="none" stroke="#241a33" stroke-width="1.5"/><circle cx="100" cy="60" r="29" fill="none" stroke="#241a33" stroke-width="1.5"/><circle cx="100" cy="60" r="16" fill="#c9825a"/><path d="M100 47a13 13 0 0 1 11 7" stroke="#e8a67f" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="100" cy="60" r="3" fill="#15101c"/></g></svg>' },
  { name: 'Study Mug', desc: 'Ceramic, 350 ml', kind: 'mug', b: 20, dur: 2400,
    land: ['mug', { vol: .8 }], act: ['mug', { vol: .5, rate: 1.2 }],
    svg: '<svg viewBox="0 0 200 120"><g class="steam"><path d="M82 28q-7-8 0-16"/><path d="M96 28q-7-8 0-16"/><path d="M110 28q-7-8 0-16"/></g><g class="body"><rect x="62" y="34" width="66" height="62" rx="10" fill="#e3d0b4"/><path d="M128 48q26 0 22 20t-22 12" stroke="#e3d0b4" stroke-width="9" fill="none"/></g></svg>' },
  { name: 'Cat Nap Tote', desc: 'Canvas bag', kind: 'tote', b: 12, dur: 800,
    land: ['paper', { vol: .35, rate: .7 }], act: ['paper', { vol: .45, rate: .75 }],
    svg: '<svg viewBox="0 0 200 120"><g class="body"><path d="M60 44h80l8 62H52z" fill="#6b4a6e"/><path d="M78 44q0-24 22-24t22 24" stroke="#6b4a6e" stroke-width="6" fill="none"/><circle cx="100" cy="76" r="14" fill="#d28f58"/></g></svg>' },
  { name: 'City Rain Poster', desc: 'A3 print', kind: 'poster', b: 8, dur: 2300,
    land: ['paper', { vol: .5 }], act: ['paper', { vol: .6, rate: 1.05 }],
    svg: '<svg viewBox="0 0 200 120"><g class="body"><rect x="58" y="10" width="84" height="100" fill="#4b5a78"/><circle cx="100" cy="46" r="16" fill="#f2b36b"/><path d="M58 110V80l22-14 22 18 20-22 20 20v28z" fill="#241a33"/></g></svg>' },
  { name: 'Sticker Pack', desc: '8 stickers', kind: 'stickers', b: 12, dur: 1200,
    land: ['paper', { vol: .3, rate: 1.2 }], act: ['page-turn', { vol: .7, rate: 1.25 }],
    svg: '<svg viewBox="0 0 200 120"><circle cx="76" cy="46" r="22" fill="#5c7a73"/><circle cx="124" cy="52" r="22" fill="#a8744f"/><g class="peel"><circle cx="98" cy="84" r="22" fill="#8a5a5a"/></g></svg>' }
];
const prefersReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

Lofi.page('store', () => {
  const shelf = $('#shelf'), shop = $('#shop'), msg = $('#shelfmsg'); if (!shelf || !shop) return;
  let on = LS.get('shelf', []); on = Array.isArray(on) ? [...new Set(on.map(Number))].filter(i => P[i]) : [];
  const save = () => LS.set('shelf', on);
  const slot = i => shelf.querySelector(`[data-s="${i}"]`);
  shelf.innerHTML = [0, 1].map(r => '<div class="board">' + [0, 1, 2].map(c => `<div class="slot" data-s="${r * 3 + c}"></div>`).join('') + '</div>').join('');

  function put(i, animate) {
    const p = P[i], el = document.createElement('button');
    el.type = 'button'; el.className = 'thing' + (animate ? ' drop' : ''); el.dataset.p = i; el.style.setProperty('--b', p.b);
    el.setAttribute('aria-label', p.name + ', on your shelf. Press to play with it.');
    el.innerHTML = p.svg; slot(i).appendChild(el); slot(i).classList.add('full');
    if (animate) setTimeout(() => el.classList.remove('drop'), 1100);
  }
  function renderShop() {
    shop.innerHTML = P.map((p, i) => `<div class="item">${p.svg.replace('<svg', '<svg aria-hidden="true"')}<b>${esc(p.name)}</b><small>${esc(p.desc)}</small><button class="btn" data-i="${i}"${on.includes(i) ? ' disabled' : ''}>${on.includes(i) ? 'On your shelf' : 'Order'}</button></div>`).join('');
    $('#clr').disabled = !on.length;
  }
  function order(i) {
    if (on.includes(i)) return;
    on.push(i); save(); renderShop();
    A().sfx('glass', { vol: .5 });                                   /* small shop-bell pling */
    const r = shelf.getBoundingClientRect(), far = r.bottom < 60 || r.top > innerHeight * .75;
    if (far) shelf.scrollIntoView({ behavior: prefersReduced() ? 'auto' : 'smooth', block: 'center' });
    msg.textContent = P[i].name + ' is on your shelf. Tap it.';
    setTimeout(() => { put(i, true); if (!prefersReduced()) A().sfx(P[i].land[0], { ...P[i].land[1], delay: .5 }); else A().sfx(P[i].land[0], P[i].land[1]); }, far ? 650 : 250);
  }
  function play(el) {
    const i = +el.dataset.p, p = P[i]; if (el.dataset.busy) return;
    el.dataset.busy = 1; el.classList.add('act-' + p.kind);
    A().sfx(p.act[0], p.act[1]);
    setTimeout(() => { el.classList.remove('act-' + p.kind); delete el.dataset.busy; }, p.dur);
  }
  shop.onclick = e => { const b = e.target.closest('[data-i]'); if (b && !b.disabled) order(+b.dataset.i); };
  shelf.onclick = e => { const t = e.target.closest('.thing'); if (t) play(t); };
  $('#clr').onclick = () => {
    if (!on.length) return;
    $$('.thing', shelf).forEach(t => t.classList.add('out'));
    on = []; save(); renderShop(); msg.textContent = 'Shelf cleared. Order something to fill it again.';
    setTimeout(() => $$('.slot', shelf).forEach(s => { s.innerHTML = ''; s.classList.remove('full'); }), prefersReduced() ? 0 : 350);
  };
  on.forEach(i => put(i, false));
  renderShop();
  msg.textContent = on.length ? 'Tap something on your shelf to play with it.' : 'Your shelf is empty. Order something and it lands here.';
});
function $$(s, r = document) { return [...r.querySelectorAll(s)]; }
})();
