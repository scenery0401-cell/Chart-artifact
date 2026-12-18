#!/usr/bin/env node
// cards.html 을 1080×1350 PNG 6장(out/)으로 굽고, 글자 넘침·겹침·줄바꿈·필수 문구·이미지 크기를 검사한다.
// 사용: npm install && node build.mjs [--preview 폴더]   (Playwright + Chromium 필요)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const outDir = path.join(here, 'out');
const args = process.argv.slice(2);
const previewDir = args.includes('--preview') ? path.resolve(args[args.indexOf('--preview') + 1] || 'preview') : null;

const BRAND = '오늘의이슈노트';
// 사용자가 준 내용에서 그대로 옮긴 문구. 카드에 빠지면 실패로 친다.
const REQUIRED = {
  '01-cover': ['광화문 마켓', '2026 총정리', '12.11 ~ 1.10', '입장료 무료', '예약 불필요', '넘겨서 보기'],
  '02-hours': ['기간', '12월 11일 ~ 1월 10일', '운영 시간', '일~목', '17:30 ~ 22:00', '금·토', '17:30 ~ 22:30', '입장료 무료', '예약 불필요'],
  '03-location': ['장소', '광화문광장 남측 · 세종로공원', '5호선 광화문역 9번 출구', '세종로 공영주차장', '5분당 430원', '1일 최대 30,900원'],
  '04-highlights': ['시간의 광장', '관람차 조형물', '마켓 빌리지', '15m 트리', '부스 32동', '글로벌 마켓', '7개국', '테이스트 가든', '푸드트럭'],
  '05-carousel': ['루돌프 회전목마', '안내 책자 받기', '스탬프 투어 완료', '무료 탑승'],
  '06-tips': ['평일 개장 직후', '한산', '장갑·핫팩', '필수', '먹거리·소품', '유료', '즐거운 연말 보내세요!'],
};
const SAFE = { left: 56, top: 84, right: 1080 - 56, bottom: 1350 - 20 };

function fontDir() {
  const tries = [];
  if (process.env.PRETENDARD_DIR) tries.push(process.env.PRETENDARD_DIR);
  try { tries.push(path.join(path.dirname(require.resolve('pretendard/package.json')), 'dist/web/static/woff2')); } catch { /* 없음 */ }
  for (const d of tries) if (fs.existsSync(path.join(d, 'Pretendard-Black.woff2'))) return d;
  throw new Error('Pretendard 글꼴을 찾지 못했습니다. 이 폴더에서 `npm install` 을 하거나 PRETENDARD_DIR 을 지정하세요.');
}

function serve(fonts) {
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const [root, rel] = url.startsWith('/fonts/') ? [fonts, url.slice(7)] : [here, url.slice(1) || 'cards.html'];
    const file = path.resolve(root, rel);
    if (!file.startsWith(path.resolve(root) + path.sep) || !types[path.extname(file)] || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(file)] });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 1, 4) !== 'PNG') throw new Error('PNG 아님: ' + file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

async function loadPlaywright() {
  try { return require('playwright'); } catch { return import('playwright'); }
}

const { chromium } = await loadPlaywright();
const server = await serve(fontDir());
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 1446 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push('요청 실패: ' + r.url()));
  await page.goto(`${base}/cards.html`);
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 30000 });
  const state = await page.evaluate(() => ({ ready: document.body.dataset.ready, error: document.body.dataset.error || '' }));
  if (state.ready !== '1') throw new Error('그리기 실패: ' + state.error);

  const fonts = await page.evaluate(() => [...document.fonts].map((x) => `${x.family} ${x.weight} ${x.status}`));
  for (const x of fonts) if (!x.endsWith('loaded')) failures.push('글꼴 못 읽음: ' + x);

  const report = await page.evaluate(({ SAFE }) => {
    const out = [];
    for (const card of document.querySelectorAll('.card')) {
      const cr = card.getBoundingClientRect();
      const issues = [];
      const boxes = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim() || n.parentElement.closest('svg')) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          boxes.push({ el: n.parentElement, text: n.textContent.trim(), x: r.left - cr.left, y: r.top - cr.top, w: r.width, h: r.height });
        }
      }
      for (const b of boxes) {
        if (b.x < SAFE.left || b.y < SAFE.top || b.x + b.w > SAFE.right || b.y + b.h > SAFE.bottom) {
          issues.push(`안전 영역 밖: "${b.text}" (${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}×${Math.round(b.h)})`);
        }
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.el === b.el) continue;
        const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        // 줄 상자는 글자보다 위아래로 넉넉하다. 낮은 쪽 높이의 15% 넘게 겹칠 때만 실제 겹침으로 본다.
        if (ix > 2 && iy > Math.max(4, 0.15 * Math.min(a.h, b.h))) issues.push(`글자 겹침: "${a.text}" × "${b.text}"`);
      }
      for (const e of card.querySelectorAll('[data-oneline]')) {
        const range = document.createRange(); range.selectNodeContents(e);
        const rs = [...range.getClientRects()].filter((r) => r.width > 0);
        const mids = rs.map((r) => r.top + r.height / 2);
        if (mids.length && Math.max(...mids) - Math.min(...mids) > 24) issues.push(`줄바꿈됨: "${e.textContent.trim()}"`);
        if (e.scrollWidth > e.clientWidth + 1) issues.push(`가로 넘침: "${e.textContent.trim()}" ${e.scrollWidth}>${e.clientWidth}`);
      }
      for (const e of card.querySelectorAll('.panel, .tile, .step, .badge, .chip, .eyebrow, .page, .brandmark, .swipe, .content, .txt, .grid')) {
        if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) {
          issues.push(`상자 넘침: .${[...e.classList].join('.')} "${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}" ${e.scrollWidth}×${e.scrollHeight} > ${e.clientWidth}×${e.clientHeight}`);
        }
      }
      // 본문 아래 끝이 눈더미 위에 있어야 한다
      const content = card.querySelector('.content');
      let bottom = 0;
      for (const e of content.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.height) bottom = Math.max(bottom, r.bottom - cr.top); }
      out.push({ name: card.dataset.name, issues, text: card.innerText, contentBottom: Math.round(bottom) });
    }
    return out;
  }, { SAFE });

  fs.mkdirSync(outDir, { recursive: true });
  const cards = page.locator('.card');
  const n = await cards.count();
  for (let i = 0; i < n; i++) {
    const r = report[i];
    const text = r.text.replace(/\s+/g, ' ');
    for (const need of [...(REQUIRED[r.name] || []), BRAND, `${i + 1}/${n}`]) {
      if (!text.includes(need)) r.issues.push(`빠진 문구: "${need}"`);
    }
    if (/undefined|NaN|\uFFFD/.test(r.text)) r.issues.push('이상한 글자(undefined/NaN/�)');
    const file = path.join(outDir, `${r.name}.png`);
    await cards.nth(i).screenshot({ path: file, animations: 'disabled' });
    const size = pngSize(file);
    if (size.width !== 1080 || size.height !== 1350) r.issues.push(`크기 ${size.width}×${size.height} (1080×1350 이어야 함)`);
    console.log(`${r.issues.length ? '✗' : '✓'} ${r.name}.png ${size.width}×${size.height}  본문 끝 y=${r.contentBottom}`);
    for (const m of r.issues) { console.log('   - ' + m); failures.push(`${r.name}: ${m}`); }
  }
  for (const e of errors) failures.push('브라우저 오류: ' + e);

  if (previewDir) { // 카드별 글자 + 한 장 모음 + 휴대폰 폭(412px) 미리보기
    fs.mkdirSync(previewDir, { recursive: true });
    fs.writeFileSync(path.join(previewDir, 'text.txt'), report.map((r) => `── ${r.name}\n${r.text}\n`).join('\n'));
    const names = report.map((r) => r.name);
    const imgs = names.map((nm) => `data:image/png;base64,${fs.readFileSync(path.join(outDir, nm + '.png')).toString('base64')}`);
    const sheet = await browser.newPage({ viewport: { width: 1240, height: 1100 }, deviceScaleFactor: 1 });
    await sheet.setContent(`<body style="margin:0;background:#202227"><div id="g" style="display:grid;grid-template-columns:repeat(3,360px);gap:20px;padding:20px;width:max-content;background:#202227">${imgs.map((s) => `<img src="${s}" style="width:360px;height:450px;display:block">`).join('')}</div></body>`);
    await sheet.locator('#g').screenshot({ path: path.join(previewDir, 'contact-sheet.png') });
    const phone = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
    for (let i = 0; i < names.length; i++) {
      await phone.setContent(`<body style="margin:0;background:#000"><img src="${imgs[i]}" style="width:412px;display:block"></body>`);
      await phone.screenshot({ path: path.join(previewDir, `phone-${names[i]}.png`), clip: { x: 0, y: 0, width: 412, height: 515 } });
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`\n검사 실패 ${failures.length}건`); process.exit(1); }
console.log('\n검사 통과: 6장 모두 1080×1350, 넘침·겹침·줄바꿈 없음, 필수 문구 포함');
