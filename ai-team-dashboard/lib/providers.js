// 팀원(서비스)별 연동. 모두 "사용자가 PC 에서 공식 CLI 에 한 번 로그인"한 상태를 그대로 쓴다.
// 사이트에서 API 키를 받지 않고, 브라우저 쿠키나 세션 토큰을 읽지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { runCli, resolveCommand, cleanEnv, needsShell } from './run-cli.js';
import { classifyError } from './prompt.js';

export const MEMBERS = [
  {
    id: 'gpt', name: 'GPT', short: 'G', color: '#19c37d', role: '글쓰기·아이디어·범용',
    service: 'ChatGPT', appUrl: 'https://chatgpt.com/', kind: 'cli',
    via: 'Codex CLI (ChatGPT 로그인)', loginHint: '터미널에서 `codex login` (또는 `codex` 실행 후 Sign in with ChatGPT)',
  },
  {
    id: 'gemini', name: 'Gemini', short: 'Ge', color: '#4f8cff', role: '검색·요약·자료 정리',
    service: 'Gemini', appUrl: 'https://gemini.google.com/app', kind: 'cli',
    via: 'Antigravity CLI (Google 로그인)', loginHint: 'Antigravity CLI(agy)를 설치하고 터미널에서 `agy` 를 한 번 실행해 Google 계정으로 로그인',
  },
  {
    id: 'claude', name: 'Claude', short: 'C', color: '#ff7a59', role: '블로그·대본·코딩',
    service: 'Claude', appUrl: 'https://claude.ai/new', kind: 'cli',
    via: 'Claude Code CLI (Claude 구독 로그인)', loginHint: '터미널에서 `claude` 실행 후 /login (구독 계정 선택)',
  },
  {
    id: 'muse', name: 'Muse', short: 'M', color: '#ff3fd8', role: '인스타·스레드',
    service: 'Meta AI', appUrl: 'https://www.meta.ai/', kind: 'app-only',
    via: '공식 구독 로그인 연동 없음',
    loginHint: 'Meta 는 소비자 계정 로그인으로 외부 앱이 모델을 부르는 공식 경로가 없어요. 개발자용 Meta Model API 는 키·결제가 필요하고 미국 한정 프리뷰예요.',
  },
];

const DEFAULTS = {
  timeoutMs: 180000,
  gpt: { command: 'codex', model: '', allowApiKeyEnv: false },
  gemini: { command: 'auto', model: '', allowApiKeyEnv: false },
  claude: { command: 'claude', model: '', allowApiKeyEnv: false },
};

export function mergeConfig(user = {}) {
  const out = { ...DEFAULTS, ...user };
  for (const id of ['gpt', 'gemini', 'claude']) out[id] = { ...DEFAULTS[id], ...(user[id] || {}) };
  return out;
}

const tail = (s, n = 600) => {
  const t = String(s || '').trim();
  return t.length > n ? `…${t.slice(-n)}` : t;
};

function fail(kind, message, extra = {}) {
  return { ok: false, kind, message: String(message || '').trim() || '(오류 메시지 없음)', ...extra };
}

function fromRun(res, outputForError) {
  if (res.spawnError) return fail(classifyError('', { spawnError: res.spawnError }), res.spawnError.message);
  if (res.timedOut) return fail('timeout', `응답이 ${Math.round(res.durationMs / 1000)}초 안에 오지 않아 중단했어요.`);
  const msg = outputForError || tail(res.stderr) || tail(res.stdout) || `종료 코드 ${res.code}`;
  return fail(classifyError(msg), msg);
}

// ---------- Claude: claude -p (Claude Code 헤드리스 모드) ----------
async function callClaude({ file, cfg, system, prompt, workDir, timeoutMs }) {
  const sysFile = path.join(workDir, 'claude-system.txt');
  fs.writeFileSync(sysFile, system, 'utf8');
  const args = [
    '-p', '--output-format', 'json',
    '--tools', '', // 내장 도구 전부 끔: 파일 수정·명령 실행 불가
    '--strict-mcp-config', // MCP 서버도 안 붙임
    '--no-session-persistence',
    '--max-turns', '1',
    '--system-prompt-file', sysFile,
  ];
  if (cfg.model) args.push('--model', cfg.model);
  const res = await runCli({ file, args, input: prompt, cwd: workDir, env: cleanEnv(process.env, { allowApiKeys: cfg.allowApiKeyEnv }), timeoutMs });
  let j = null;
  try { j = JSON.parse(res.stdout.trim().split('\n').pop()); } catch { /* JSON 아님 */ }
  if (j && j.type === 'result') {
    if (!j.is_error && j.subtype === 'success' && typeof j.result === 'string' && j.result.trim()) {
      return { ok: true, text: j.result.trim(), model: Object.keys(j.modelUsage || {})[0] || '', durationMs: res.durationMs };
    }
    const detail = [j.result, j.api_error_status && `HTTP ${j.api_error_status}`, j.subtype !== 'success' && j.subtype].filter(Boolean).join(' · ');
    return fail(classifyError(detail), detail || '빈 응답');
  }
  return fromRun(res);
}

// ---------- GPT: codex exec (ChatGPT 로그인 재사용) ----------
async function callCodex({ file, cfg, system, prompt, workDir, timeoutMs }) {
  const outFile = path.join(workDir, `codex-last-${process.pid}-${Date.now()}.txt`);
  const args = [
    'exec', '--skip-git-repo-check',
    '--sandbox', 'read-only', // 명령이 돌더라도 쓰기 불가
    '--ephemeral', '--color', 'never',
    '-C', workDir, '-o', outFile,
  ];
  if (cfg.model) args.push('-m', cfg.model);
  args.push('-'); // 질문은 stdin 으로
  const res = await runCli({ file, args, input: `${system}\n\n${prompt}`, cwd: workDir, env: cleanEnv(process.env, { allowApiKeys: cfg.allowApiKeyEnv }), timeoutMs });
  let text = '';
  try { text = fs.readFileSync(outFile, 'utf8').trim(); } catch { /* 파일 없음 */ }
  try { fs.unlinkSync(outFile); } catch { /* 없음 */ }
  if (res.code === 0 && text) return { ok: true, text, model: cfg.model || '', durationMs: res.durationMs };
  const err = tail(res.stderr.split('\n').filter((l) => !/^Reading additional input from stdin/.test(l)).join('\n'));
  if (res.code === 0 && !text) return fail('failed', err || '종료는 했지만 답변이 비어 있어요.');
  return fromRun(res, err);
}

// ---------- Gemini: agy -p (Antigravity CLI) 또는 gemini -p (구 Gemini CLI) ----------
async function callAgy({ file, cfg, system, prompt, workDir, timeoutMs }) {
  // agy 는 공식 문서상 질문을 -p 값으로 받는다. Windows .cmd 셸로는 안전하게 넘길 수 없어 막는다.
  if (needsShell(file)) return fail('config', `agy 가 .cmd 로 설치돼 있어 질문을 안전하게 넘길 수 없어요(${file}). 공식 설치 스크립트의 agy.exe 를 쓰세요.`);
  const full = `${system}\n\n${prompt}`;
  if (full.length > 24000) return fail('config', '질문이 너무 길어요(24,000자 초과).');
  const args = ['-p', full];
  if (cfg.model) args.push('-m', cfg.model);
  const res = await runCli({ file, args, input: '', cwd: workDir, env: cleanEnv(process.env, { allowApiKeys: cfg.allowApiKeyEnv }), timeoutMs });
  const text = res.stdout.trim();
  if (res.code === 0 && text) return { ok: true, text, model: cfg.model || '', durationMs: res.durationMs };
  if (res.code === 0) return fail('failed', '종료는 했지만 답변이 비어 있어요.');
  return fromRun(res);
}

async function callGeminiCli({ file, cfg, system, prompt, workDir, timeoutMs }) {
  const args = ['-p', 'Answer the message above.', '-o', 'json', '--skip-trust', '--approval-mode', 'plan'];
  if (cfg.model) args.push('-m', cfg.model);
  const res = await runCli({ file, args, input: `${system}\n\n${prompt}\n`, cwd: workDir, env: cleanEnv(process.env, { allowApiKeys: cfg.allowApiKeyEnv }), timeoutMs });
  const tryJson = (s) => { try { return JSON.parse(s.trim()); } catch { return null; } };
  const j = tryJson(res.stdout) || tryJson(res.stderr);
  if (j && typeof j.response === 'string' && j.response.trim() && !j.error) {
    return { ok: true, text: j.response.trim(), model: cfg.model || '', durationMs: res.durationMs };
  }
  if (j && j.error) return fail(classifyError(j.error.message), j.error.message);
  return fromRun(res);
}

// ---------- 공개 인터페이스 ----------
function geminiCommand(cfg) {
  if (cfg.command && cfg.command !== 'auto') return { name: path.basename(cfg.command).replace(/\.(exe|cmd|bat)$/i, ''), file: resolveCommand(cfg.command) };
  const agy = resolveCommand('agy');
  if (agy) return { name: 'agy', file: agy };
  const gem = resolveCommand('gemini');
  if (gem) return { name: 'gemini', file: gem };
  return { name: 'agy', file: null };
}

export function locate(id, config) {
  const cfg = config[id];
  if (id === 'gemini') return geminiCommand(cfg);
  if (!cfg) return { name: null, file: null };
  return { name: cfg.command, file: resolveCommand(cfg.command) };
}

/** 모델 호출 없이 설치·로그인 여부만 확인(가능한 CLI 만). 결과로 '연결됨'을 만들지 않는다. */
export async function detect(id, config) {
  const member = MEMBERS.find((m) => m.id === id);
  if (member.kind !== 'cli') return { found: false, kind: member.kind, checkedAt: Date.now() };
  const { name, file } = locate(id, config);
  const out = { found: !!file, command: name, path: file, loggedIn: null, checkedAt: Date.now() };
  if (!file) return out;
  const env = cleanEnv(process.env, { allowApiKeys: config[id].allowApiKeyEnv });
  if (id === 'claude') {
    const r = await runCli({ file, args: ['auth', 'status'], env, timeoutMs: 20000 });
    try { out.loggedIn = !!JSON.parse(r.stdout).loggedIn; } catch { out.loggedIn = r.code === 0 ? true : r.code === 1 ? false : null; }
  } else if (id === 'gpt') {
    const r = await runCli({ file, args: ['login', 'status'], env, timeoutMs: 20000 });
    out.loggedIn = r.code === 0 ? true : /not logged in/i.test(r.stdout + r.stderr) ? false : null;
  }
  return out;
}

export async function callMember(id, { system, prompt, config, workDir }) {
  const member = MEMBERS.find((m) => m.id === id);
  if (!member) return fail('config', `알 수 없는 팀원: ${id}`);
  if (member.kind !== 'cli') return fail('config', `${member.name}는 대시보드에서 직접 호출할 수 없어요(미지원).`);
  const { name, file } = locate(id, config);
  if (!file) return fail('not_installed', `${name} 명령을 찾지 못했어요. ${member.loginHint}`);
  const cfg = config[id];
  const args = { file, cfg, system, prompt, workDir, timeoutMs: config.timeoutMs };
  fs.mkdirSync(workDir, { recursive: true });
  if (id === 'claude') return callClaude(args);
  if (id === 'gpt') return callCodex(args);
  if (name === 'gemini') return callGeminiCli(args);
  return callAgy(args);
}
