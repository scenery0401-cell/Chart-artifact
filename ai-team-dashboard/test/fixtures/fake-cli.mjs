#!/usr/bin/env node
// 단위 테스트용 가짜 CLI. 실제 서비스 연동 검증에는 쓰지 않는다(그건 test/e2e.mjs 가 실제 CLI 로 한다).
import fs from 'node:fs';
import path from 'node:path';

const name = path.basename(process.argv[1]).replace(/\.(mjs|js)$/, '');
const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE || 'ok';
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', run);

function run() {
  if (mode === 'sleep') { setTimeout(() => {}, 60000); return; }
  if (mode === 'envcheck') {
    const leaked = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID'].filter((k) => process.env[k]);
    return reply(`leaked=${leaked.join(',') || 'none'}`);
  }
  if (mode === 'echo') return reply(`got:${input.slice(-200)}${args.includes('-p') && name === 'agy' ? `|arg:${args[args.indexOf('-p') + 1].slice(-120)}` : ''}`);
  if (mode === 'auth') return failAuth();
  if (mode === 'empty') return reply('');
  return reply(`${name} 답변`);
}

function reply(text) {
  if (name === 'claude') {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, modelUsage: { 'fake-model': {} } }));
  } else if (name === 'codex') {
    const out = args[args.indexOf('-o') + 1];
    fs.writeFileSync(out, text);
  } else if (name === 'gemini') {
    process.stdout.write(JSON.stringify({ session_id: 'x', response: text, stats: {} }));
  } else {
    process.stdout.write(text);
  }
  process.exit(0);
}

function failAuth() {
  if (name === 'claude') {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }));
    process.exit(1);
  }
  if (name === 'codex') { process.stderr.write('Reading additional input from stdin. Close stdin to start the turn.\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.\n'); process.exit(1); }
  if (name === 'gemini') { process.stderr.write(JSON.stringify({ error: { type: 'Error', message: 'Please set an Auth method in your settings.json', code: 41 } })); process.exit(41); }
  process.stderr.write('You are not signed in. Run agy to sign in.\n');
  process.exit(1);
}
