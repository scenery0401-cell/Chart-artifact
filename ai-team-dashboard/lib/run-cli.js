// 공식 CLI(claude / codex / agy / gemini)를 자식 프로세스로 실행하는 공용 도우미.
// - 질문 내용은 가능한 한 stdin 으로 넘긴다(셸 해석을 피하려고).
// - 시간 초과 시 자식·손자 프로세스까지 정리한다.
// - API 키 환경변수는 기본으로 넘기지 않는다(구독 로그인 대신 유료 API 로 새는 것 방지).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const IS_WIN = process.platform === 'win32';

// 이 값들은 각 CLI 가 "있으면 구독 대신 API 키로 과금"하는 변수들이다.
export const API_KEY_VARS = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN',
  'OPENAI_API_KEY', 'CODEX_API_KEY',
  'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_USE_VERTEXAI',
];

// 대시보드를 Claude Code 터미널 안에서 켰을 때 따라오는 "상위 세션" 변수는 지운다.
// 사용자가 일부러 쓰는 설정(설정 폴더, 구독 토큰, Git Bash 경로 등)은 남긴다.
const CLAUDE_KEEP = /^CLAUDE_(CONFIG_DIR|CODE_OAUTH_TOKEN|CODE_GIT_BASH_PATH|CODE_USE_BEDROCK|CODE_USE_VERTEX|CODE_USE_FOUNDRY)$/;

export function cleanEnv(base = process.env, { allowApiKeys = false } = {}) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v == null) continue;
    if (k === 'CLAUDECODE') continue;
    if (/^CLAUDE_/.test(k) && !CLAUDE_KEEP.test(k)) continue;
    if (!allowApiKeys && API_KEY_VARS.includes(k)) continue;
    env[k] = v;
  }
  env.NO_COLOR = '1';
  env.FORCE_COLOR = '0';
  return env;
}

// PATH 에 없더라도 공식 설치 스크립트가 흔히 쓰는 폴더도 찾아본다.
function extraDirs() {
  const home = os.homedir();
  const dirs = [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local')];
  if (IS_WIN) {
    if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
  } else {
    dirs.push('/usr/local/bin', '/opt/homebrew/bin');
  }
  return dirs;
}

export function resolveCommand(cmd, { pathEnv } = {}) {
  if (!cmd) return null;
  if (path.isAbsolute(cmd)) return isRunnable(cmd) ? cmd : null;
  const raw = pathEnv ?? process.env.PATH ?? process.env.Path ?? '';
  const dirs = [...raw.split(path.delimiter), ...extraDirs()].filter(Boolean);
  const exts = IS_WIN
    ? ['.exe', ...(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(Boolean)]
    : [''];
  for (const d of dirs) {
    const dir = d.replace(/^"|"$/g, '');
    for (const ext of [...new Set(exts)]) {
      const p = path.join(dir, cmd + ext);
      if (isRunnable(p)) return p;
    }
  }
  return null;
}

function isRunnable(p) {
  try {
    if (!fs.statSync(p).isFile()) return false;
    if (!IS_WIN) fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

export function needsShell(file) {
  return IS_WIN && /\.(cmd|bat)$/i.test(file);
}

// Windows .cmd 를 셸로 실행할 때 쓰는 인자 따옴표 처리.
// 사용자 질문은 여기로 오지 않는다(질문은 stdin). 고정 인자·경로만 온다.
function quoteForCmd(a) {
  const s = String(a);
  if (/[\r\n%!^"]/.test(s)) throw new Error(`이 인자는 Windows 셸로 안전하게 넘길 수 없어요: ${s.slice(0, 40)}`);
  return `"${s}"`;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    try { child.kill('SIGKILL'); } catch { /* 이미 끝남 */ }
  }
}

const MAX_OUT = 4 * 1024 * 1024;

/**
 * @returns {Promise<{code:number|null, signal:string|null, stdout:string, stderr:string, timedOut:boolean, durationMs:number, spawnError?:Error}>}
 */
export function runCli({ file, args = [], input = '', cwd, env, timeoutMs = 180000 }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    try {
      if (needsShell(file)) {
        const line = [quoteForCmd(file), ...args.map(quoteForCmd)].join(' ');
        child = spawn(line, { cwd, env, shell: true, windowsHide: true });
      } else {
        child = spawn(file, args, { cwd, env, windowsHide: true, detached: !IS_WIN });
      }
    } catch (err) {
      resolve({ code: null, signal: null, stdout: '', stderr: '', timedOut: false, durationMs: 0, spawnError: err });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let done = false;
    const finish = (extra) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, timedOut, durationMs: Date.now() - started, ...extra });
    };
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { if (stdout.length < MAX_OUT) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < MAX_OUT) stderr += d; });
    child.on('error', (err) => finish({ code: null, signal: null, spawnError: err }));
    child.on('close', (code, signal) => finish({ code, signal }));
    child.stdin.on('error', () => { /* 자식이 stdin 을 먼저 닫아도 무시 */ });
    child.stdin.end(input, 'utf8');
  });
}
