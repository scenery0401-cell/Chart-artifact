// 실제 서버 + 실제 CLI 로 돌리는 브라우저 테스트(Playwright, Chromium).
// PC(1920×1080)와 갤럭시 S24 "에뮬레이션"(360×780, DPR 3)으로 확인한다. 실기기 테스트가 아니다.
//   npm run e2e
//   E2E_EXTRA_PATH=/경로/bin  → 그 폴더의 CLI 를 PATH 앞에 둔다
// 결과: test-output/ 에 스크린샷과 e2e-report.json
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'test-output');
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 8799);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aiteam-e2e-'));
const LONG = 150000;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${String(detail).slice(0, 200)}` : ''}`);
}

// ---------- 서버 시작(LAN 모드: 갤럭시는 같은 Wi-Fi 주소 + 접속 코드로 들어온다) ----------
const env = {
  ...process.env,
  AITEAM_DATA_DIR: DATA,
  AITEAM_TICK_MS: '2000',
  PATH: [process.env.E2E_EXTRA_PATH, process.env.PATH].filter(Boolean).join(path.delimiter),
};
const server = spawn(process.execPath, ['server.js', '--lan', `--port=${PORT}`], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
const stopServer = () => { try { server.kill('SIGINT'); } catch { /* 이미 끝남 */ } };
process.on('exit', stopServer);

const until = async (fn, ms, label) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch { /* 재시도 */ } await new Promise((r) => setTimeout(r, 300)); }
  throw new Error(`시간 초과: ${label}`);
};
await until(() => /\[Muse\]/.test(serverLog), 60000, '서버 시작·상태 확인');
const pairCode = serverLog.match(/접속 코드: ([A-Z0-9]+)/)?.[1];
const lanIp = serverLog.match(/같은 Wi-Fi: http:\/\/([\d.]+):/)?.[1];
console.log(serverLog.trim());
const BASE = `http://localhost:${PORT}`;
const api = (p) => fetch(BASE + p).then((r) => r.json());

// 알림 권한은 headless-shell 빌드가 항상 거부하므로 정식 Chromium(새 headless 모드)을 쓴다.
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || 'chromium' }).catch(() => chromium.launch());
const pageErrors = [];
const watch = (page, tag) => {
  page.on('pageerror', (e) => pageErrors.push(`${tag}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // 일부러 틀린 접속 코드를 넣는 단계의 401 은 예상된 것
    if (/status of 401/.test(m.text()) && /\/api\/pair$/.test(m.location()?.url || '')) return;
    pageErrors.push(`${tag} console: ${m.text()} @ ${m.location()?.url || ''}`);
  });
};
const chipOf = (page, id) => page.locator(`#members .member[data-id="${id}"] .chip`).getAttribute('data-code');
const countFrom = (page, from, status) => page.locator(`.msg[data-from="${from}"]${status ? `[data-status="${status}"]` : ''}`).count();
const lastText = (page, from) => page.locator(`.msg[data-from="${from}"][data-status="done"] .bubble`).last().innerText();

try {
  // ====================== PC (1920×1080) ======================
  const pc = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await pc.grantPermissions(['notifications'], { origin: BASE });
  const page = await pc.newPage();
  watch(page, 'PC');
  await page.goto(`${BASE}/#chat`);
  await page.waitForSelector('#live[data-state="open"]', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('#members .member[data-id]').length === 4);
  const initial = {};
  for (const id of ['gpt', 'gemini', 'claude', 'muse']) initial[id] = await chipOf(page, id);
  check('PC: 실시간 연결 표시', await page.locator('#live-text').innerText() === '실시간 연결됨');
  check('PC: 처음엔 아무도 "연결됨"이 아니다(실제 답을 받기 전)', !Object.values(initial).includes('connected'), JSON.stringify(initial));
  check('PC: Muse 는 미지원', initial.muse === 'unsupported');
  await page.screenshot({ path: path.join(OUT, '01-pc-initial.png') });

  // 1) 실제 연동 하나 끝까지: Claude 연결 테스트
  await page.locator('#members .member[data-id="claude"] button', { hasText: '연결 테스트' }).click();
  await until(async () => (await chipOf(page, 'claude')) !== 'unverified', LONG, 'Claude 연결 테스트');
  const claudeChip = await chipOf(page, 'claude');
  const testBox = await page.locator('#members .member[data-id="claude"] .m-test').innerText().catch(() => '');
  check('PC: Claude 연결 테스트 → 실제 답변 받고 연결됨', claudeChip === 'connected', testBox);

  // 2) @멘션 1:1 + 답을 기다리는 동안 입력창이 막히지 않는지
  const before = await countFrom(page, 'claude', 'done');
  await page.fill('#input', '@Claude 대시보드 테스트야. 7 곱하기 6은? 숫자만 답해 줘.');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.msg[data-from="claude"][data-status="pending"], .msg[data-from="claude"][data-status="queued"]', { timeout: 10000 }).catch(() => {});
  await page.locator('#input').pressSequentially('답 오는 동안 쓰는 초안', { delay: 5 });
  await until(async () => (await countFrom(page, 'claude', 'done')) > before, LONG, 'Claude 1:1 답변');
  const ans = await lastText(page, 'claude');
  check('PC: @Claude 1:1 질문에 실제 답변 도착', /42/.test(ans), ans);
  check('PC: 답이 와도 입력창이 비활성화되지 않고 초안이 그대로', (await page.locator('#input').isEnabled()) && (await page.inputValue('#input')) === '답 오는 동안 쓰는 초안');
  await page.fill('#input', '');

  // 3) '전체' 보내기: 미연결 제외, 한 서비스 실패해도 다른 답은 온다
  await page.selectOption('#to', 'all');
  await page.fill('#input', '비교 테스트: 대한민국의 수도를 한 단어로만 답해 주세요.');
  const route = await page.locator('#route').innerText();
  const statesNow = {};
  for (const id of ['gpt', 'gemini', 'claude', 'muse']) statesNow[id] = await chipOf(page, id);
  const cBefore = await countFrom(page, 'claude', 'done');
  const notesBefore = await page.locator('.msg.system').count();
  await page.locator('#send').click();
  await until(async () => (await countFrom(page, 'claude', 'done')) > cBefore, LONG, '전체: Claude 답');
  const expectGemini = ['unverified', 'error', 'connected'].includes(statesNow.gemini);
  if (expectGemini) await until(async () => (await countFrom(page, 'gemini', 'error')) + (await countFrom(page, 'gemini', 'done')) > 0, LONG, '전체: Gemini 결과');
  const note = await page.locator('.msg.system').nth(notesBefore).innerText().catch(() => '');
  check('PC: 전체 → 받는 사람 미리보기 표시', route.length > 0, `${route} | 상태 ${JSON.stringify(statesNow)}`);
  check('PC: 전체 → 미지원·로그인 필요 팀원은 빼고 이유를 남김', /Muse\(미지원\)/.test(note), note);
  check('PC: 전체 → Claude 실제 답변', /서울/.test(await lastText(page, 'claude')), await lastText(page, 'claude'));
  if (expectGemini) {
    const gErr = await page.locator('.msg[data-from="gemini"][data-status="error"] .bubble').last().innerText().catch(() => '');
    const gOk = await countFrom(page, 'gemini', 'done');
    check('PC: 전체 → Gemini 는 실제 결과대로 표시(실패면 원문 오류, 가짜 답 없음)', gOk > 0 || gErr.length > 0, gErr || '답변 받음');
  }

  // 4) 로그인 안 된 서비스에 직접 보내면 원문 오류를 그대로
  const gptState = await chipOf(page, 'gpt');
  if (gptState !== 'not_installed') {
    await page.fill('#input', '@GPT 안녕, 짧게 인사해 줘.');
    await page.keyboard.press('Enter');
    await until(async () => (await countFrom(page, 'gpt', 'error')) + (await countFrom(page, 'gpt', 'done')) > 0, LONG, 'GPT 결과');
    const gptErr = await page.locator('.msg[data-from="gpt"][data-status="error"] .bubble').last().innerText().catch(() => '');
    const gptDone = await countFrom(page, 'gpt', 'done');
    check('PC: @GPT → 로그인 안 됐으면 "로그인 필요"와 CLI 원문 오류 표시', gptDone > 0 || /로그인 필요/.test(gptErr), gptErr || '답변 받음');
    check('PC: GPT 상태칩이 실제 결과와 일치', gptDone > 0 ? (await chipOf(page, 'gpt')) === 'connected' : (await chipOf(page, 'gpt')) === 'needs_login', await chipOf(page, 'gpt'));
  }
  await page.screenshot({ path: path.join(OUT, '02-pc-chat.png') });

  // 5) 새로고침 후 기록 유지
  const n1 = await page.locator('#messages .msg').count();
  await page.locator('#input').pressSequentially('보내기 전 초안', { delay: 5 });
  await page.reload();
  await page.waitForSelector('#live[data-state="open"]');
  await page.waitForFunction((n) => document.querySelectorAll('#messages .msg').length >= n, n1, { timeout: 10000 }).catch(() => {});
  const n2 = await page.locator('#messages .msg').count();
  check('PC: 새로고침 후 채팅 기록 유지', n2 === n1 && n1 > 0, `${n1} → ${n2}`);
  check('PC: 새로고침 후 보내지 않은 초안 유지', (await page.inputValue('#input')) === '보내기 전 초안');
  await page.fill('#input', '');
  check('PC: 새로고침 후에도 Claude 연결됨 유지', (await chipOf(page, 'claude')) === 'connected');

  // 6) 알림(대시보드가 열려 있을 때)
  await page.locator('#notify-btn').click();
  await page.waitForTimeout(800);
  const titles = async () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title));
  check('PC: 알림 테스트 표시', (await titles()).includes('AI 팀 알림 테스트'), JSON.stringify(await titles()));
  await page.locator('.nav-btn[data-view="routines"]').click();
  await page.evaluate(() => fetch('/api/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: "@Claude 알림 테스트야. '알림'이라고만 답해 줘.", to: 'claude' }) }));
  await until(async () => (await titles()).includes('Claude 답장'), LONG, '답장 알림');
  check('PC: 다른 화면을 보는 중 답장이 오면 알림', true);

  // 7) 루틴: 수동 실행 → 승인 대기, Muse 루틴은 막힘, 예약 실행
  const addRoutine = async (title, owner, prompt, time = '') => {
    await page.locator('#add-routine summary').click();
    await page.fill('#routine-form [name=title]', title);
    await page.selectOption('#routine-owner', owner);
    await page.fill('#routine-form [name=prompt]', prompt);
    if (time) await page.fill('#routine-form [name=time]', time);
    await page.locator('#routine-form button[type=submit]').click();
    await page.waitForSelector(`.routine .r-title:text-is("${title}")`);
  };
  const routineCard = (title) => page.locator('.routine', { has: page.locator(`.r-title:text-is("${title}")`) });
  await addRoutine('오늘의 응원 문구', 'claude', '오늘 하루를 위한 짧은 응원 문구를 한 줄로 써 줘.');
  await routineCard('오늘의 응원 문구').locator('button', { hasText: '지금 실행' }).click();
  await until(async () => (await routineCard('오늘의 응원 문구').locator('.chip').getAttribute('data-code')) === 'review', LONG, '루틴 수동 실행');
  check('PC: 루틴 수동 실행 → 결과가 승인 대기로(자동 게시 없음)', true);
  check('PC: 승인 대기 도착 알림', (await until(async () => (await titles()).includes('승인 대기 도착'), 10000, '승인 알림').catch(() => false)) === true);

  await addRoutine('인스타 카드 문구', 'muse', '오늘의 카드 문구 써 줘');
  await routineCard('인스타 카드 문구').locator('button', { hasText: '지금 실행' }).click();
  await until(async () => (await routineCard('인스타 카드 문구').locator('.chip').getAttribute('data-code')) === 'blocked', 10000, 'Muse 루틴');
  check('PC: Muse 루틴은 실행하지 않고 막힘(미지원) 표시', /미지원/.test(await routineCard('인스타 카드 문구').locator('.r-note').innerText()));

  const now = new Date();
  const at = new Date(now.getTime() + (now.getSeconds() > 45 ? 120000 : 60000));
  const hhmm = at.toTimeString().slice(0, 5);
  await addRoutine('예약 실행 테스트', 'claude', "'예약 실행 확인'이라고만 답해 줘.", hhmm);
  console.log(`  (예약 시각 ${hhmm} 까지 기다림)`);
  const scheduled = await until(async () => (await api('/api/state')).approvals.find((a) => a.source?.scheduled && a.title === '예약 실행 테스트'), 200000, '예약 실행');
  check('PC: 예약 시각이 되면 실제로 실행되고 결과는 승인 대기로', !!scheduled && scheduled.status === 'pending', scheduled?.content);
  await page.screenshot({ path: path.join(OUT, '03-pc-routines.png') });

  // 8) 승인 대기: 채팅 답변 올리기, 승인 처리
  await page.locator('.nav-btn[data-view="chat"]').click();
  await page.locator('.msg[data-from="claude"][data-status="done"]').first().locator('button', { hasText: '승인 대기로' }).click();
  await page.locator('.nav-btn[data-view="approvals"]').click();
  const pendingCount = await page.locator('#approvals .approval').count();
  check('PC: 승인 대기 목록(채팅 답변 + 루틴 결과)', pendingCount >= 3, `${pendingCount}건`);
  await page.locator('#approvals .approval', { hasText: '오늘의 응원 문구' }).locator('button', { hasText: '승인' }).click();
  await page.waitForTimeout(500);
  const state = await api('/api/state');
  const approved = state.approvals.find((a) => a.title === '오늘의 응원 문구');
  check('PC: 승인하면 기록만 바뀌고 루틴은 완료(외부 실행 없음)', approved?.status === 'approved' && state.routines.find((r) => r.title === '오늘의 응원 문구')?.status === 'done');
  await page.screenshot({ path: path.join(OUT, '04-pc-approvals.png') });
  await page.locator('.nav-btn[data-view="chat"]').click();

  // ====================== 갤럭시 S24 에뮬레이션 ======================
  if (!lanIp || !pairCode) {
    check('갤럭시: LAN 주소·접속 코드 확인', false, 'LAN 주소가 없는 환경');
  } else {
    const mob = await browser.newContext({ ...devices['Galaxy S24'], locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    const m = await mob.newPage();
    watch(m, 'Galaxy');
    const LAN = `http://${lanIp}:${PORT}`;
    await m.goto(`${LAN}/#chat`);
    check('갤럭시: 같은 Wi-Fi 주소로 처음 오면 접속 코드 화면', new URL(m.url()).pathname === '/pair', m.url());
    await m.screenshot({ path: path.join(OUT, '05-galaxy-pair.png') });
    await m.fill('#code', 'WRONG111');
    await m.locator('#pair-form button').click();
    await m.waitForSelector('#err:not(:empty)');
    check('갤럭시: 틀린 코드는 거절', /맞지 않/.test(await m.locator('#err').innerText()));
    await m.fill('#code', pairCode);
    await m.locator('#pair-form button').click();
    await m.waitForSelector('#live[data-state="open"]', { timeout: 20000 });
    await m.waitForFunction(() => document.querySelectorAll('#messages .msg').length > 0);
    check('갤럭시: 코드 입력 후 PC 와 같은 대화 기록이 보임', (await m.locator('#messages .msg').count()) >= n1);
    const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('갤럭시: 가로 스크롤 없음(360px 화면에 맞음)', overflow <= 0, `넘침 ${overflow}px`);
    check('갤럭시: 하단 탭(팀 채팅/루틴/승인) 표시', await m.locator('.tabbar').isVisible());
    const notifyMini = await m.locator('#notify-mini').getAttribute('title');
    check('갤럭시: http 주소에서는 알림 불가를 숨기지 않고 안내', /쓸 수 없어요/.test(notifyMini || ''), notifyMini);
    await m.locator('#members .member[data-id="claude"]').tap();
    await m.waitForSelector('#member-sheet');
    check('갤럭시: 팀원 칩을 누르면 상태 상세·연결 테스트·앱에서 열기', (await m.locator('#member-sheet a', { hasText: '앱에서 열기' }).count()) === 1);
    await m.locator('#messages').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await m.screenshot({ path: path.join(OUT, '06-galaxy-chat.png') });

    const mb = await countFrom(m, 'claude', 'done');
    await m.locator('#members .member[data-id="claude"]').tap(); // 상세 닫기
    await m.locator('#input').tap();
    await m.fill('#input', "@Claude 갤럭시 화면에서 보내는 테스트야. '확인'이라고만 답해 줘.");
    await m.locator('#send').tap();
    await until(async () => (await countFrom(m, 'claude', 'done')) > mb, LONG, '갤럭시 → Claude');
    const mAns = await lastText(m, 'claude');
    check('갤럭시: 전송 버튼으로 보낸 질문에 실제 답변 도착', /확인/.test(mAns), mAns);
    await until(async () => (await page.locator('.bubble', { hasText: '갤럭시 화면에서 보내는 테스트야' }).count()) > 0, 10000, 'PC 실시간 반영');
    check('PC: 갤럭시에서 보낸 대화가 새로고침 없이 실시간으로 보임', true);
    await m.screenshot({ path: path.join(OUT, '07-galaxy-reply.png') });
    const k1 = await m.locator('#messages .msg').count();
    await m.reload();
    await m.waitForSelector('#live[data-state="open"]');
    await m.waitForFunction((n) => document.querySelectorAll('#messages .msg').length >= n, k1, { timeout: 10000 }).catch(() => {});
    check('갤럭시: 새로고침 후 기록 유지', (await m.locator('#messages .msg').count()) === k1);
    await m.locator('.tab-btn[data-view="routines"]').tap();
    await m.screenshot({ path: path.join(OUT, '08-galaxy-routines.png') });
    await m.locator('.tab-btn[data-view="approvals"]').tap();
    await m.screenshot({ path: path.join(OUT, '09-galaxy-approvals.png') });
    check('갤럭시: 승인 대기 탭 표시', (await m.locator('#approvals .approval').count()) >= 1);
    await mob.close();
  }
  await pc.close();
} catch (err) {
  check('예외 없이 끝까지 실행', false, err.stack || err.message);
} finally {
  await browser.close();
  stopServer();
}

check('화면 스크립트 오류 없음', pageErrors.length === 0, pageErrors.join(' | '));
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'e2e-report.json'), JSON.stringify({ when: new Date().toISOString(), results, serverLog }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} 통과${failed.length ? ` · 실패 ${failed.length}` : ''} · 스크린샷: ${OUT}`);
process.exit(failed.length ? 1 : 0);
