/* 광화문 마켓 2026 카드뉴스: 머리글(블로그 이름·쪽 번호), 아이콘, 장식(전구·눈·눈더미·그림)을 그린다.
   장식은 글자 상자를 피해서 놓는다. 무작위 값은 카드마다 고정된 씨앗을 써서 매번 같은 그림이 나온다. */
(() => {
  'use strict';
  const BRAND = '오늘의이슈노트';
  const NS = 'http://www.w3.org/2000/svg';
  const W = 1080, H = 1350;
  const C = {
    gold: '#f3c56b', goldHi: '#ffe4a3', goldLo: '#d69a38', red: '#e8343f', redLo: '#b51d30',
    cream: '#fff4dc', ink: '#0b1838', bulbRed: '#ff4d57', bulbGold: '#ffd166', bulbWhite: '#fff6dc',
  };
  const cards = [...document.querySelectorAll('.card')];
  const TOTAL = cards.length;

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function s(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function layer(cls, x, y, w, h) {
    const e = s('svg', { class: cls, viewBox: `0 0 ${w} ${h}`, width: w, height: h, 'aria-hidden': 'true' });
    e.style.left = x + 'px'; e.style.top = y + 'px';
    return e;
  }
  const f = (n) => (+n).toFixed(1);

  function iconSvg(name) {
    const inner = (window.ICONS || {})[name];
    if (!inner) throw new Error('아이콘 없음: ' + name);
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }

  /* 공용 그라데이션·필터 */
  function addDefs() {
    const d = s('svg', { width: 0, height: 0, 'aria-hidden': 'true' });
    d.style.position = 'absolute';
    d.innerHTML = `<defs>
      <radialGradient id="glow-red"><stop offset="0" stop-color="#ff5a64" stop-opacity=".85"/><stop offset="1" stop-color="#ff5a64" stop-opacity="0"/></radialGradient>
      <radialGradient id="glow-gold"><stop offset="0" stop-color="#ffd36b" stop-opacity=".85"/><stop offset="1" stop-color="#ffd36b" stop-opacity="0"/></radialGradient>
      <radialGradient id="glow-white"><stop offset="0" stop-color="#fff3d0" stop-opacity=".8"/><stop offset="1" stop-color="#fff3d0" stop-opacity="0"/></radialGradient>
      <radialGradient id="glow-warm"><stop offset="0" stop-color="#f3c56b" stop-opacity=".30"/><stop offset=".55" stop-color="#f3c56b" stop-opacity=".10"/><stop offset="1" stop-color="#f3c56b" stop-opacity="0"/></radialGradient>
      <linearGradient id="snow-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#eef3fd"/><stop offset="1" stop-color="#d3e0f7"/></linearGradient>
      <linearGradient id="snow-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfdcf5"/><stop offset="1" stop-color="#9fb4de"/></linearGradient>
      <linearGradient id="tree" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#23946a"/><stop offset="1" stop-color="#0c4433"/></linearGradient>
      <linearGradient id="gold-stroke" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9b0"/><stop offset="1" stop-color="#d69a38"/></linearGradient>
      <linearGradient id="gold-plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3c56b"/><stop offset="1" stop-color="#b9802a"/></linearGradient>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4b2c"/><stop offset="1" stop-color="#55331e"/></linearGradient>
      <filter id="f-blur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="1.6"/></filter>
    </defs>`;
    document.body.prepend(d);
  }

  /* 머리글 + 아이콘 + 블로그 이름 */
  function addHeaders() {
    cards.forEach((card, i) => {
      const top = document.createElement('header');
      top.className = 'top';
      top.innerHTML = `<p class="brand">${iconSvg('snowflake')}<span>${BRAND}</span></p><p class="page">${i + 1}/${TOTAL}</p>`;
      card.appendChild(top);
    });
    document.querySelectorAll('[data-brand]').forEach((n) => { n.textContent = BRAND; });
    document.querySelectorAll('i[data-icon]').forEach((n) => { n.innerHTML = iconSvg(n.dataset.icon); });
  }

  /* 글자 상자(장식이 피해야 할 곳) */
  function textBoxes(card) {
    const cr = card.getBoundingClientRect();
    const sel = '.top > *, .eyebrow, .chip, .title, .cover-title > *, .keyline, .rule, .panel, .badge, .tile, .step, .outro > *, .swipe';
    return [...card.querySelectorAll(sel)].map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left - cr.left, y: r.top - cr.top, w: r.width, h: r.height };
    });
  }
  const inBox = (b, x, y, pad) => x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad;
  function circleHitsBox(b, x, y, r) {
    const nx = Math.max(b.x, Math.min(x, b.x + b.w)), ny = Math.max(b.y, Math.min(y, b.y + b.h));
    return (x - nx) ** 2 + (y - ny) ** 2 < r * r;
  }

  /* 눈 결정 */
  function crystal(g, cx, cy, size, rot, op) {
    const r = size / 2;
    const k = s('g', { transform: `translate(${f(cx)} ${f(cy)}) rotate(${f(rot)})`, opacity: op, stroke: '#fff', fill: 'none', 'stroke-width': f(Math.max(1.6, size / 24)), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
    for (let i = 0; i < 6; i++) {
      const arm = s('g', { transform: `rotate(${i * 60})` }, k);
      s('line', { x1: 0, y1: -r * 0.14, x2: 0, y2: -r }, arm);
      for (const [at, len] of [[0.42, 0.26], [0.68, 0.2]]) {
        const y = -r * at, l = r * len * 0.72;
        s('polyline', { points: `${f(-l)},${f(y - l)} 0,${f(y)} ${f(l)},${f(y - l)}` }, arm);
      }
    }
    s('polygon', { points: [0, 1, 2, 3, 4, 5].map((i) => { const a = (i * 60 - 90) * Math.PI / 180; return `${f(Math.cos(a) * r * 0.14)},${f(Math.sin(a) * r * 0.14)}`; }).join(' ') }, k);
  }

  /* 맨 위 전구 줄 */
  function garland(g) {
    const kinds = ['red', 'gold', 'white'];
    const fill = { red: C.bulbRed, gold: C.bulbGold, white: C.bulbWhite };
    let n = 0;
    for (const [x0, x1] of [[-40, 540], [540, 1120]]) {
      const y0 = 4, xm = (x0 + x1) / 2, cy = y0 + 2 * 44;
      s('path', { d: `M ${x0} ${y0} Q ${xm} ${cy} ${x1} ${y0}`, fill: 'none', stroke: '#24345a', 'stroke-width': 4 }, g);
      const count = 7;
      for (let i = 1; i <= count; i++) {
        const t = i / (count + 1);
        const px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * xm + t * t * x1;
        const py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y0;
        const dx = 2 * (1 - t) * (xm - x0) + 2 * t * (x1 - xm), dy = 2 * (1 - t) * (cy - y0) + 2 * t * (y0 - cy);
        const kind = kinds[n++ % 3];
        const b = s('g', { transform: `translate(${f(px)} ${f(py)}) rotate(${f(Math.atan2(dy, dx) * 180 / Math.PI)})` }, g);
        s('circle', { cx: 0, cy: 23, r: 32, fill: `url(#glow-${kind})` }, b);
        s('rect', { x: -5.5, y: 0, width: 11, height: 10, rx: 2, fill: '#c9a14a' }, b);
        s('ellipse', { cx: 0, cy: 22, rx: 9.5, ry: 13.5, fill: fill[kind] }, b);
        s('ellipse', { cx: -3.2, cy: 17.5, rx: 2.6, ry: 4.6, fill: 'rgba(255,255,255,.75)' }, b);
      }
    }
  }

  /* 배경: 전구 + 눈송이(글자 피함) */
  function background(card, seed, opt) {
    const R = rng(seed);
    const svg = layer('bg', 0, 0, W, H);
    card.prepend(svg);
    const boxes = textBoxes(card).concat(opt.avoid || []);
    const dots = s('g', {}, svg);
    for (let i = 0; i < opt.dots; i++) {
      const x = R() * W, y = 60 + R() * (H - 60);
      const big = R() < 0.13;
      const r = big ? 4 + R() * 3.5 : 1.5 + R() * 2.6;
      const op = big ? 0.35 + R() * 0.3 : 0.3 + R() * 0.55;
      if (boxes.some((b) => inBox(b, x, y, r + 6))) continue;
      const c = s('circle', { cx: f(x), cy: f(y), r: f(r), fill: '#fff', opacity: op.toFixed(2) }, dots);
      if (big) c.setAttribute('filter', 'url(#f-blur)');
    }
    const flakes = s('g', {}, svg);
    const placed = [];
    for (const size of opt.crystals) {
      for (let tryNo = 0; tryNo < 600; tryNo++) {
        const x = -size * 0.2 + R() * (W + size * 0.4), y = 170 + R() * (H - 330);
        const rr = size / 2 + 14;
        if (boxes.some((b) => circleHitsBox(b, x, y, rr))) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + rr + 30)) continue;
        placed.push({ x, y, r: rr });
        crystal(flakes, x, y, size, R() * 60, (size > 110 ? 0.16 : 0.22 + R() * 0.12).toFixed(2));
        break;
      }
    }
    garland(s('g', {}, svg));
  }

  /* 아래 눈더미 */
  function snowbank(card, seed, baseY, amp) {
    const R = rng(seed);
    const svg = layer('bank', 0, 0, W, H);
    card.appendChild(svg);
    const wave = (y, a, step) => {
      const pts = [];
      for (let x = -80; ; x += step) { pts.push([x, y + (R() - 0.5) * 2 * a]); if (x >= W + 40) break; }
      let d = `M ${pts[0][0]} ${H + 20} L ${pts[0][0]} ${f(pts[0][1])}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
        d += ` C ${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
      }
      return d + ` L ${pts[pts.length - 1][0]} ${H + 20} Z`;
    };
    s('path', { d: wave(baseY - 24, amp * 0.9, 150), fill: 'url(#snow-back)', opacity: 0.6 }, svg);
    s('path', { d: wave(baseY, amp, 190), fill: 'url(#snow-front)', class: 'front' }, svg);
    for (let i = 0; i < 16; i++) { // 눈 위 반짝임
      const x = 30 + R() * (W - 60), y = baseY + 34 + R() * (H - baseY - 50);
      s('circle', { cx: f(x), cy: f(y), r: f(1.6 + R() * 2), fill: '#b9cdf3', opacity: 0.8 }, svg);
    }
  }

  /* 별 */
  function star(g, cx, cy, r, fill, glow = true) {
    if (glow) s('circle', { cx, cy, r: r * 2.4, fill: 'url(#glow-gold)' }, g);
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.46 : r;
      pts.push(`${f(cx + Math.cos(a) * rr)},${f(cy + Math.sin(a) * rr)}`);
    }
    s('polygon', { points: pts.join(' '), fill, stroke: '#fff3c4', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }, g);
  }

  /* 표지 그림: 관람차 + 트리 + 마켓 부스 */
  function ferrisWheel(p, cx, cy, r) {
    const g = s('g', {}, p);
    s('circle', { cx, cy, r: r + 90, fill: 'url(#glow-warm)' }, g);
    const legY = cy + r + 170;
    s('path', { d: `M ${cx - 140} ${legY} L ${cx} ${cy} L ${cx + 140} ${legY}`, fill: 'none', stroke: 'url(#gold-stroke)', 'stroke-width': 11, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, g);
    s('line', { x1: cx - 92, y1: cy + r * 0.92, x2: cx + 92, y2: cy + r * 0.92, stroke: C.goldLo, 'stroke-width': 6, 'stroke-linecap': 'round' }, g);
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8;
      s('line', { x1: f(cx + Math.cos(a) * 26), y1: f(cy + Math.sin(a) * 26), x2: f(cx + Math.cos(a) * r), y2: f(cy + Math.sin(a) * r), stroke: C.gold, 'stroke-width': 2.6, opacity: 0.85 }, g);
    }
    s('circle', { cx, cy, r, fill: 'none', stroke: 'url(#gold-stroke)', 'stroke-width': 8 }, g);
    s('circle', { cx, cy, r: r * 0.84, fill: 'none', stroke: C.gold, 'stroke-width': 3, opacity: 0.8 }, g);
    s('circle', { cx, cy, r: r * 0.36, fill: 'none', stroke: C.gold, 'stroke-width': 3, opacity: 0.8 }, g);
    for (let k = 0; k < 32; k++) {
      const a = k * Math.PI / 16 + Math.PI / 32;
      const x = cx + Math.cos(a) * r * 0.92, y = cy + Math.sin(a) * r * 0.92;
      s('circle', { cx: f(x), cy: f(y), r: 9, fill: 'url(#glow-white)' }, g);
      s('circle', { cx: f(x), cy: f(y), r: 3.6, fill: k % 2 ? C.bulbWhite : C.goldHi }, g);
    }
    s('circle', { cx, cy, r: 24, fill: C.gold, stroke: C.goldLo, 'stroke-width': 4 }, g);
    s('circle', { cx, cy, r: 9, fill: C.ink }, g);
    const cols = [C.red, C.gold, C.red, C.cream];
    for (let k = 0; k < 10; k++) {
      const a = k * Math.PI / 5 - Math.PI / 2;
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
      const cab = s('g', { transform: `translate(${f(px)} ${f(py)})` }, g);
      const col = cols[k % 4];
      s('line', { x1: 0, y1: 0, x2: 0, y2: 13, stroke: C.goldHi, 'stroke-width': 3 }, cab);
      s('path', { d: 'M -23 19 Q 0 4 23 19 Z', fill: col }, cab);
      s('rect', { x: -22, y: 17, width: 44, height: 31, rx: 8, fill: col }, cab);
      s('rect', { x: -15, y: 22, width: 30, height: 12, rx: 3, fill: '#fff1c4', opacity: 0.92 }, cab);
    }
  }

  function tree(p, cx, top, h, w) {
    const g = s('g', {}, p);
    s('ellipse', { cx, cy: top + h * 0.55, rx: w * 0.9, ry: h * 0.6, fill: 'url(#glow-warm)' }, g);
    s('rect', { x: cx - 22, y: top + h * 0.86, width: 44, height: h * 0.16, fill: 'url(#wood)' }, g);
    const tiers = [{ a: 0.44, b: 0.92, w: 1 }, { a: 0.24, b: 0.67, w: 0.8 }, { a: 0.06, b: 0.41, w: 0.56 }];
    for (const t of tiers) {
      const y0 = top + h * t.a, y1 = top + h * t.b, hw = w * t.w / 2;
      s('path', { d: `M ${cx} ${f(y0)} L ${f(cx + hw)} ${f(y1)} Q ${cx} ${f(y1 + 30)} ${f(cx - hw)} ${f(y1)} Z`, fill: 'url(#tree)', stroke: '#0a3a2b', 'stroke-width': 2, 'stroke-linejoin': 'round' }, g);
      s('path', { d: `M ${f(cx + hw - 8)} ${f(y1 - 1)} Q ${cx} ${f(y1 + 27)} ${f(cx - hw + 8)} ${f(y1 - 1)}`, fill: 'none', stroke: '#eef4ff', 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.92 }, g);
      // 금색 전구 줄(대각선)
      const ya = y0 + (y1 - y0) * 0.5, yb = y0 + (y1 - y0) * 0.82;
      const xa = cx - hw * 0.5, xb = cx + hw * 0.78;
      const mx = (xa + xb) / 2, my = Math.max(ya, yb) + 18;
      s('path', { d: `M ${f(xa)} ${f(ya)} Q ${f(mx)} ${f(my)} ${f(xb)} ${f(yb)}`, fill: 'none', stroke: C.gold, 'stroke-width': 3, opacity: 0.9 }, g);
      for (let i = 0; i <= 6; i++) {
        const u = i / 6, x = (1 - u) ** 2 * xa + 2 * (1 - u) * u * mx + u * u * xb, y = (1 - u) ** 2 * ya + 2 * (1 - u) * u * my + u * u * yb;
        s('circle', { cx: f(x), cy: f(y), r: 8, fill: 'url(#glow-white)' }, g);
        s('circle', { cx: f(x), cy: f(y), r: 3.2, fill: C.bulbWhite }, g);
      }
    }
    const orn = [[-0.62, 0.84, 0], [0.12, 0.74, 1], [0.6, 0.9, 0], [-0.18, 0.93, 1], [-0.42, 0.6, 1], [0.38, 0.56, 0], [-0.05, 0.47, 0], [0.22, 0.31, 1], [-0.2, 0.27, 0]];
    for (const [u, v, k] of orn) {
      const y = top + h * v;
      const halfAt = (() => { // 그 높이에서 트리 폭의 반
        for (const t of tiers) { const y0 = top + h * t.a, y1 = top + h * t.b; if (y >= y0 + (y1 - y0) * 0.35 && y <= y1) return (w * t.w / 2) * (y - y0) / (y1 - y0); }
        return w * 0.2;
      })();
      const x = cx + u * halfAt;
      s('circle', { cx: f(x), cy: f(y), r: 13, fill: k ? C.gold : C.red, stroke: 'rgba(0,0,0,.2)', 'stroke-width': 1 }, g);
      s('circle', { cx: f(x - 4), cy: f(y - 4), r: 3.6, fill: 'rgba(255,255,255,.75)' }, g);
    }
    star(g, cx, top + h * 0.035, 36, C.gold);
  }

  function stall(p, x, base, w, h, roof) {
    const g = s('g', {}, p);
    const bodyTop = base - h * 0.62;
    s('rect', { x, y: f(bodyTop), width: w, height: f(h * 0.62), fill: 'url(#wood)' }, g);
    s('rect', { x: x + 14, y: f(bodyTop + 30), width: w - 28, height: f(h * 0.24), rx: 6, fill: '#ffd27a' }, g);
    s('ellipse', { cx: x + w / 2, cy: f(bodyTop + 30 + h * 0.12), rx: w * 0.55, ry: h * 0.22, fill: 'url(#glow-gold)', opacity: 0.6 }, g);
    const n = 6, aw = w + 16, ax = x - 8, ay = bodyTop - 4;
    for (let i = 0; i < n; i++) {
      const xa = ax + aw * i / n, xb = ax + aw * (i + 1) / n;
      s('path', { d: `M ${f(xa)} ${f(ay - 22)} L ${f(xb)} ${f(ay - 22)} L ${f(xb)} ${f(ay)} Q ${f((xa + xb) / 2)} ${f(ay + 16)} ${f(xa)} ${f(ay)} Z`, fill: i % 2 ? C.cream : C.red }, g);
    }
    const peak = ay - 22 - h * 0.34;
    s('path', { d: `M ${f(ax - 6)} ${f(ay - 22)} L ${f(ax + aw / 2)} ${f(peak)} L ${f(ax + aw + 6)} ${f(ay - 22)} Z`, fill: roof }, g);
    s('path', { d: `M ${f(ax + 4)} ${f(ay - 26)} L ${f(ax + aw / 2)} ${f(peak + 4)} L ${f(ax + aw - 4)} ${f(ay - 26)}`, fill: 'none', stroke: '#f4f8ff', 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
  }

  function coverScene(card) {
    const top = 700;
    const p = layer('scene', 0, top, W, H - top);
    card.appendChild(p);
    ferrisWheel(p, 808, 300, 192);
    stall(p, 430, 545, 150, 160, '#9b2433');
    stall(p, 600, 560, 132, 140, '#7f1d2c');
    tree(p, 250, 82, 500, 330);
    const R = rng(77);
    for (let i = 0; i < 26; i++) { // 그림 앞 눈송이
      const x = R() * W, y = 60 + R() * 470, r = 2 + R() * 4;
      s('circle', { cx: f(x), cy: f(y), r: f(r), fill: '#fff', opacity: (0.45 + R() * 0.45).toFixed(2), filter: r > 4.5 ? 'url(#f-blur)' : '' }, p);
    }
  }

  /* 5장 그림: 루돌프 회전목마 */
  function reindeer(g0, x, y) {
    const g = s('g', { transform: `translate(${x} ${y})` }, g0);
    s('path', { d: 'M -7 -15 L -15 -36 M -11 -26 L -22 -29 M -13 -32 L -9 -42 M 7 -15 L 15 -36 M 11 -26 L 22 -29 M 13 -32 L 9 -42', stroke: C.goldHi, 'stroke-width': 3.6, 'stroke-linecap': 'round', fill: 'none' }, g);
    s('ellipse', { cx: -17, cy: -9, rx: 8.5, ry: 4.6, fill: '#8f5530', transform: 'rotate(-25 -17 -9)' }, g);
    s('ellipse', { cx: 17, cy: -9, rx: 8.5, ry: 4.6, fill: '#8f5530', transform: 'rotate(25 17 -9)' }, g);
    s('ellipse', { cx: 0, cy: 0, rx: 15.5, ry: 18.5, fill: '#b06d3e' }, g);
    s('ellipse', { cx: 0, cy: 10, rx: 10.5, ry: 8.5, fill: '#dcaa7c' }, g);
    s('circle', { cx: -6, cy: -3, r: 2.5, fill: '#1b1410' }, g);
    s('circle', { cx: 6, cy: -3, r: 2.5, fill: '#1b1410' }, g);
    s('circle', { cx: 0, cy: 14, r: 12, fill: 'url(#glow-red)' }, g);
    s('circle', { cx: 0, cy: 13, r: 6, fill: '#ff3b45' }, g);
  }
  function carouselArt(card) {
    const box = card.querySelector('.title').getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const w = 250, h = 290, k = 1.1; // 그림 좌표는 250×290, 화면에는 1.1배
    const x = W - 66 - Math.round(w * k), y = Math.round(box.top - cr.top - 116);
    const p = layer('carousel-art', x, y, w, h);
    p.setAttribute('width', Math.round(w * k)); p.setAttribute('height', Math.round(h * k));
    card.appendChild(p);
    const cx = w / 2, apex = 36, baseY = 112, x0 = 12, x1 = w - 12, n = 8;
    s('ellipse', { cx, cy: 160, rx: 140, ry: 150, fill: 'url(#glow-warm)' }, p);
    for (let i = 0; i < n; i++) {
      const xa = x0 + (x1 - x0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n;
      s('path', { d: `M ${cx} ${apex} L ${f(xa)} ${baseY} L ${f(xb)} ${baseY} Z`, fill: i % 2 ? C.cream : C.red }, p);
    }
    for (let i = 0; i < n; i++) {
      const xa = x0 + (x1 - x0) * i / n, xb = x0 + (x1 - x0) * (i + 1) / n;
      s('path', { d: `M ${f(xa)} ${baseY} Q ${f((xa + xb) / 2)} ${baseY + 26} ${f(xb)} ${baseY} Z`, fill: i % 2 ? C.red : C.gold }, p);
    }
    s('rect', { x: x0 - 4, y: baseY - 6, width: x1 - x0 + 8, height: 10, rx: 5, fill: C.gold }, p);
    for (let i = 0; i <= 8; i++) {
      const bx = x0 + (x1 - x0) * i / 8;
      s('circle', { cx: f(bx), cy: baseY - 1, r: 8, fill: 'url(#glow-white)' }, p);
      s('circle', { cx: f(bx), cy: baseY - 1, r: 3.4, fill: C.bulbWhite }, p);
    }
    star(p, cx, 24, 17, C.goldHi);
    for (const px of [46, cx, w - 46]) s('line', { x1: f(px), y1: baseY + 16, x2: f(px), y2: 262, stroke: C.goldHi, 'stroke-width': 5, 'stroke-linecap': 'round' }, p);
    reindeer(p, 46, 206);
    reindeer(p, cx, 180);
    reindeer(p, w - 46, 214);
    s('ellipse', { cx, cy: 268, rx: 122, ry: 19, fill: 'url(#gold-plate)' }, p);
    s('ellipse', { cx, cy: 262, rx: 122, ry: 15, fill: C.goldHi }, p);
  }

  async function main() {
    addDefs();
    addHeaders();
    await Promise.all([...document.fonts].map((ff) => ff.load().catch(() => null)));
    await document.fonts.ready;
    const cfg = {
      '01-cover': { seed: 101, dots: 150, crystals: [128, 64, 52, 44], bank: [1236, 18], avoid: [{ x: 60, y: 760, w: 1000, h: 560 }] },
      '02-hours': { seed: 202, dots: 170, crystals: [176, 70, 54, 46, 40], bank: [1270, 14] },
      '03-location': { seed: 303, dots: 170, crystals: [176, 66, 52, 44], bank: [1270, 14] },
      '04-highlights': { seed: 404, dots: 170, crystals: [150, 64, 50, 42], bank: [1270, 14] },
      '05-carousel': { seed: 505, dots: 170, crystals: [70, 56, 46, 40], bank: [1270, 14] },
      '06-tips': { seed: 606, dots: 170, crystals: [168, 66, 50, 42], bank: [1270, 14] },
    };
    for (const card of cards) {
      const c = cfg[card.dataset.name];
      if (card.dataset.name === '05-carousel') carouselArt(card);
      const avoid = (c.avoid || []).slice();
      const art = card.querySelector('.carousel-art');
      if (art) avoid.push({ x: parseFloat(art.style.left), y: parseFloat(art.style.top), w: art.width.baseVal.value, h: art.height.baseVal.value });
      avoid.push({ x: 0, y: c.bank[0] - 40, w: W, h: H }); // 눈더미 위로는 결정 대신 작은 눈만
      background(card, c.seed, { dots: c.dots, crystals: c.crystals, avoid });
      if (card.dataset.name === '01-cover') coverScene(card);
      snowbank(card, c.seed + 1, c.bank[0], c.bank[1]);
    }
    document.body.dataset.ready = '1';
  }
  main().catch((e) => { document.body.dataset.ready = 'error'; document.body.dataset.error = String(e && e.stack || e); console.error(e); });
})();
