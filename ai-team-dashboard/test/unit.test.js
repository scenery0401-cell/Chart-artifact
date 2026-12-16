// 실행: npm test  (Node 내장 테스트 러너, 외부 서비스 호출 없음)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseMentions, classifyError, buildPrompt } from '../lib/prompt.js';
import { callMember, mergeConfig, MEMBERS } from '../lib/providers.js';
import { Store } from '../lib/store.js';
import { Team } from '../lib/team.js';
import { createApp } from '../server.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `aiteam-${p}-`));
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error('시간 안에 조건이 맞지 않음');
};

// 가짜 CLI 들을 claude / codex / agy / gemini 이름으로 복사
const fakeDir = tmp('bin');
for (const n of ['claude', 'codex', 'agy', 'gemini']) {
  const p = path.join(fakeDir, n);
  fs.copyFileSync(path.join(HERE, 'fixtures', 'fake-cli.mjs'), p);
  fs.chmodSync(p, 0o755);
}
const fakeConfig = (extra = {}) => mergeConfig({
  timeoutMs: 5000,
  claude: { command: path.join(fakeDir, 'claude') },
  gpt: { command: path.join(fakeDir, 'codex') },
  gemini: { command: path.join(fakeDir, 'agy') },
  ...extra,
});
const withMode = async (mode, fn) => {
  const prev = process.env.FAKE_MODE;
  process.env.FAKE_MODE = mode;
  try { return await fn(); } finally { if (prev === undefined) delete process.env.FAKE_MODE; else process.env.FAKE_MODE = prev; }
};

test('@멘션 해석', () => {
  assert.deepEqual(parseMentions('@Claude 안녕'), ['claude']);
  assert.deepEqual(parseMentions('@gpt 랑 @제미나이 둘 다'), ['gpt', 'gemini']);
  assert.deepEqual(parseMentions('@Claude야 이거 봐줘'), ['claude']);
  assert.deepEqual(parseMentions('@전체 공지'), ['all']);
  assert.deepEqual(parseMentions('이메일 a@b.com 은 멘션 아님'), []);
  assert.deepEqual(parseMentions('그냥 질문'), []);
});

test('오류 분류: 실제 CLI 들이 내는 문구', () => {
  assert.equal(classifyError('Error: Not logged in. Run `codex login` or set CODEX_API_KEY.'), 'auth');
  assert.equal(classifyError('Please set an Auth method in your settings.json or specify one of the following environment variables'), 'auth');
  assert.equal(classifyError('Not logged in · Please run /login'), 'auth');
  assert.equal(classifyError('429 Too Many Requests'), 'quota');
  assert.equal(classifyError("You've hit your usage limit"), 'quota');
  assert.equal(classifyError('', { timedOut: true }), 'timeout');
  assert.equal(classifyError('', { spawnError: Object.assign(new Error('x'), { code: 'ENOENT' }) }), 'not_installed');
  assert.equal(classifyError('something odd'), 'failed');
});

test('프롬프트에는 그 팀원과의 대화만 들어간다(비교가 서로 영향받지 않게)', () => {
  const claude = MEMBERS.find((m) => m.id === 'claude');
  const msgs = [
    { id: '1', from: 'me', targets: ['claude', 'gpt'], text: '첫 질문' },
    { id: '2', from: 'claude', status: 'done', text: '클로드 답' },
    { id: '3', from: 'gpt', status: 'done', text: 'GPT 답' },
    { id: '4', from: 'me', targets: ['gpt'], text: 'GPT 에게만' },
    { id: '5', from: 'me', targets: ['claude'], text: '새 질문' },
  ];
  const p = buildPrompt({ member: claude, messages: msgs, current: msgs[4] });
  assert.match(p, /나: 첫 질문/);
  assert.match(p, /Claude: 클로드 답/);
  assert.doesNotMatch(p, /GPT 답|GPT 에게만/);
  assert.match(p, /\[새 메시지\]\n나: 새 질문$/);
});

test('어댑터: 성공 응답을 그대로 돌려준다', async () => {
  const cfg = fakeConfig();
  const workDir = tmp('work');
  for (const id of ['claude', 'gpt', 'gemini']) {
    const r = await withMode('ok', () => callMember(id, { system: 's', prompt: 'p', config: cfg, workDir }));
    assert.equal(r.ok, true, `${id}: ${r.message}`);
  }
  const r = await withMode('ok', () => callMember('claude', { system: 's', prompt: 'p', config: cfg, workDir }));
  assert.equal(r.text, 'claude 답변');
  assert.equal(r.model, 'fake-model');
});

test('어댑터: 로그인 안 된 CLI 는 로그인 필요로 분류', async () => {
  const cfg = fakeConfig();
  const workDir = tmp('work');
  for (const id of ['claude', 'gpt', 'gemini']) {
    const r = await withMode('auth', () => callMember(id, { system: 's', prompt: 'p', config: cfg, workDir }));
    assert.equal(r.ok, false);
    assert.equal(r.kind, 'auth', `${id}: ${r.message}`);
  }
  const g = await withMode('auth', () => callMember('gemini', { system: 's', prompt: 'p', config: fakeConfig({ gemini: { command: path.join(fakeDir, 'gemini') } }), workDir }));
  assert.equal(g.kind, 'auth');
});

test('어댑터: 빈 답·시간 초과·미설치·Muse 는 실패로 표시(가짜 답 없음)', async () => {
  const workDir = tmp('work');
  const empty = await withMode('empty', () => callMember('gemini', { system: 's', prompt: 'p', config: fakeConfig(), workDir }));
  assert.equal(empty.ok, false);
  const slow = await withMode('sleep', () => callMember('claude', { system: 's', prompt: 'p', config: fakeConfig({ timeoutMs: 400 }), workDir }));
  assert.equal(slow.kind, 'timeout');
  const missing = await callMember('gpt', { system: 's', prompt: 'p', config: fakeConfig({ gpt: { command: '/nope/codex' } }), workDir });
  assert.equal(missing.kind, 'not_installed');
  const muse = await callMember('muse', { system: 's', prompt: 'p', config: fakeConfig(), workDir });
  assert.equal(muse.ok, false);
});

test('어댑터: API 키·상위 세션 변수는 CLI 에 넘기지 않는다(구독 대신 유료 API 로 새는 것 방지)', async () => {
  const keep = { ...process.env };
  Object.assign(process.env, { ANTHROPIC_API_KEY: 'x', OPENAI_API_KEY: 'x', CODEX_API_KEY: 'x', GEMINI_API_KEY: 'x', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x' });
  try {
    const r = await withMode('envcheck', () => callMember('claude', { system: 's', prompt: 'p', config: fakeConfig(), workDir: tmp('work') }));
    assert.equal(r.text, 'leaked=none');
    const opt = await withMode('envcheck', () => callMember('claude', { system: 's', prompt: 'p', config: fakeConfig({ claude: { command: path.join(fakeDir, 'claude'), allowApiKeyEnv: true } }), workDir: tmp('work') }));
    assert.match(opt.text, /ANTHROPIC_API_KEY/);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
  }
});

test('어댑터: 질문은 stdin 으로, agy 는 공식 방식대로 -p 값으로 넘어간다', async () => {
  const workDir = tmp('work');
  const tricky = '따옴표 " 와 $(rm -rf ~) ; & | 는 그냥 글자';
  const c = await withMode('echo', () => callMember('claude', { system: 's', prompt: tricky, config: fakeConfig(), workDir }));
  assert.ok(c.text.endsWith(tricky));
  const a = await withMode('echo', () => callMember('gemini', { system: 's', prompt: tricky, config: fakeConfig(), workDir }));
  assert.ok(a.text.endsWith(tricky));
});

// ---------- 팀 로직 ----------
function makeTeam({ call, detects = {} } = {}) {
  const store = new Store(path.join(tmp('store'), 'db.json'));
  const events = [];
  const team = new Team({ store, config: mergeConfig({}), workDir: tmp('work'), broadcast: (e, p) => events.push([e, p]), call, detectFn: async (id) => detects[id] || { found: true, loggedIn: null, checkedAt: Date.now() } });
  return { team, store, events };
}

test('설치·로그인만 확인된 서비스는 연결됨이 아니라 확인 전', async () => {
  const { team } = makeTeam({ detects: { claude: { found: true, loggedIn: true, command: 'claude', checkedAt: Date.now() } } });
  await team.refreshDetect();
  assert.equal(team.status('claude').code, 'unverified');
  assert.equal(team.status('muse').code, 'unsupported');
});

test('전체 보내기: 미지원·미설치·로그인 필요는 빼고, 한 서비스가 실패해도 다른 답은 온다', async () => {
  const call = async (id) => {
    if (id === 'gpt') { await new Promise((r) => setTimeout(r, 30)); return { ok: false, kind: 'auth', message: 'Error: Not logged in.' }; }
    return { ok: true, text: `${id} 실제 답`, durationMs: 5 };
  };
  const now = Date.now();
  const { team, store } = makeTeam({ call, detects: {
    gpt: { found: true, loggedIn: null, command: 'codex', checkedAt: now },
    claude: { found: true, loggedIn: true, command: 'claude', checkedAt: now },
    gemini: { found: false, command: 'agy', checkedAt: now },
  } });
  await team.refreshDetect();
  const { replies, skipped } = team.sendUserMessage({ text: '같은 질문', to: 'all' });
  assert.deepEqual(replies.map((r) => r.from).sort(), ['claude', 'gpt']);
  assert.deepEqual(skipped.map((s) => s.id).sort(), ['gemini', 'muse']);
  await until(() => replies.every((r) => ['done', 'error'].includes(r.status)));
  const byId = Object.fromEntries(replies.map((r) => [r.from, r]));
  assert.equal(byId.claude.status, 'done');
  assert.equal(byId.claude.text, 'claude 실제 답');
  assert.equal(byId.gpt.status, 'error');
  assert.equal(byId.gpt.errorKind, 'auth');
  assert.equal(byId.gpt.text, '');
  assert.equal(team.status('claude').code, 'connected');
  assert.equal(team.status('gpt').code, 'needs_login');
  // 다음 '전체'부터는 로그인 필요인 GPT 도 빠진다
  const second = team.resolveTargets('또 질문', 'all');
  assert.deepEqual(second.targets, ['claude']);
  // 직접 부르면 다시 시도한다(방금 로그인했을 수 있으니)
  assert.deepEqual(team.resolveTargets('@GPT 다시', 'all').targets, ['gpt']);
  assert.deepEqual(team.resolveTargets('@Muse 해줘', 'all').targets, []);
  // 저장 후 다시 열어도 기록이 남는다
  store.flush();
  const again = new Store(store.file);
  assert.equal(again.data.messages.length, store.data.messages.length);
  assert.ok(again.data.messages.some((m) => m.text === 'claude 실제 답'));
});

test('서버가 답을 기다리다 꺼졌으면 다시 켤 때 중단으로 표시', () => {
  const file = path.join(tmp('store'), 'db.json');
  const s = new Store(file);
  s.data.messages.push({ id: 'x', from: 'claude', status: 'pending', text: '' });
  s.flush();
  const s2 = new Store(file);
  assert.equal(s2.markInterrupted(), 1);
  assert.equal(s2.data.messages[0].status, 'error');
});

test('예약 루틴: 시간이 되면 실행하고 결과는 승인 대기로만', async () => {
  const { team } = makeTeam({ call: async () => ({ ok: true, text: '아침 카드 초안', durationMs: 1 }) });
  await team.refreshDetect();
  const r = team.createRoutine({ title: '아침 카드', owner: 'claude', prompt: '초안 써줘', time: '23:59' });
  assert.equal(r.lastScheduledDate, null);
  const at = new Date(); at.setHours(23, 59, 30, 0);
  team.tick(at);
  await until(() => r.status === 'review');
  const a = team.data.approvals.at(-1);
  assert.equal(a.status, 'pending');
  assert.equal(a.content, '아침 카드 초안');
  assert.equal(a.source.scheduled, true);
  team.tick(at); // 같은 날 두 번 돌지 않음
  assert.equal(team.data.approvals.length, 1);
  team.decide(a.id, 'approved');
  assert.equal(r.status, 'done');
  // 이미 지난 시각으로 만들면 오늘은 돌지 않는다
  const past = team.createRoutine({ title: '지난 시각', owner: 'claude', prompt: 'x', time: '00:00' });
  assert.ok(past.lastScheduledDate);
});

test('루틴 담당이 미지원(Muse)이면 실행하지 않고 막힘으로', async () => {
  const { team } = makeTeam({ call: async () => { throw new Error('호출되면 안 됨'); } });
  const r = team.createRoutine({ title: '인스타', owner: 'muse', prompt: '써줘' });
  team.runRoutine(r.id);
  assert.equal(r.status, 'blocked');
  assert.match(r.note, /미지원/);
});

// ---------- 서버 보호 ----------
function req(port, { method = 'GET', path: p = '/', headers = {}, body, host } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: host || '127.0.0.1', port, method, path: p, headers }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

test('서버: 다른 사이트 요청·낯선 Host·JSON 아닌 요청은 거절', async () => {
  const app = createApp({ dataDir: tmp('data'), config: {}, detectFn: async () => ({ found: false, checkedAt: Date.now() }) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const { port } = app.server.address();
  try {
    assert.equal((await req(port, { path: '/api/state', headers: { host: `127.0.0.1:${port}` } })).status, 200);
    assert.equal((await req(port, { path: '/api/state', headers: { host: 'evil.example' } })).status, 421);
    const json = { 'content-type': 'application/json', host: `127.0.0.1:${port}` };
    assert.equal((await req(port, { method: 'POST', path: '/api/messages', headers: { ...json, origin: 'https://evil.example' }, body: '{"text":"x"}' })).status, 403);
    assert.equal((await req(port, { method: 'POST', path: '/api/messages', headers: { host: `127.0.0.1:${port}`, 'content-type': 'text/plain' }, body: 'x' })).status, 415);
    assert.equal((await req(port, { path: '/../server.js', headers: { host: `127.0.0.1:${port}` } })).status !== 200, true);
    const page = await req(port, { path: '/', headers: { host: `localhost:${port}` } });
    assert.equal(page.status, 200);
    assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  } finally { await app.close(); }
});

test('서버(LAN 모드): 다른 기기는 접속 코드가 있어야 쓴다', async (t) => {
  const lanIp = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  if (!lanIp) { t.skip('LAN 주소 없음'); return; }
  const app = createApp({ dataDir: tmp('data'), config: {}, lan: true, detectFn: async () => ({ found: false, checkedAt: Date.now() }) });
  await new Promise((r) => app.server.listen(0, '0.0.0.0', r));
  const { port } = app.server.address();
  const H = { host: `${lanIp}:${port}` };
  try {
    assert.equal((await req(port, { host: lanIp, path: '/api/state', headers: H })).status, 401);
    assert.equal((await req(port, { host: lanIp, path: '/', headers: H })).status, 302);
    const cross = await req(port, { host: lanIp, method: 'POST', path: '/api/pair', headers: { ...H, origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ code: app.secret.pairCode }) });
    assert.equal(cross.status, 403, '다른 사이트에서는 맞는 코드라도 거절');
    const bad = await req(port, { host: lanIp, method: 'POST', path: '/api/pair', headers: { ...H, 'content-type': 'application/json' }, body: '{"code":"WRONG123"}' });
    assert.equal(bad.status, 401);
    const ok = await req(port, { host: lanIp, method: 'POST', path: '/api/pair', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ code: app.secret.pairCode }) });
    assert.equal(ok.status, 200);
    const cookie = ok.headers['set-cookie'][0].split(';')[0];
    assert.equal((await req(port, { host: lanIp, path: '/api/state', headers: { ...H, cookie } })).status, 200);
    // 이 PC(localhost)에서는 코드 없이 된다
    assert.equal((await req(port, { path: '/api/state', headers: { host: `localhost:${port}` } })).status, 200);
  } finally { await app.close(); }
});
