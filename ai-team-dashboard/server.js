// AI 팀 대시보드 로컬 서버. 인터넷에 공개하지 않는다.
//   npm start      → 이 PC 에서만 (http://localhost:8787)
//   npm run lan    → 같은 Wi-Fi 의 갤럭시에서도 (접속 코드 필요)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Store } from './lib/store.js';
import { Team } from './lib/team.js';
import { mergeConfig } from './lib/providers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

const isLoopback = (addr = '') => addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createApp({
  dataDir = path.join(ROOT, 'data'),
  config: configOverride,
  lan = false,
  call, detectFn,
  allowedHosts = [],
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const userConfig = configOverride ?? loadJson(path.join(ROOT, 'ai-team.config.json'), {});
  const config = mergeConfig(userConfig);
  const store = new Store(path.join(dataDir, 'db.json'));
  const interrupted = store.markInterrupted();

  // ---------- 실시간(SSE) ----------
  const clients = new Set();
  const broadcast = (event, payload) => {
    const line = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) res.write(line);
  };
  const team = new Team({ store, config, workDir: path.join(dataDir, 'work'), broadcast, call, detectFn });

  // ---------- 접속 보호 ----------
  const secretFile = path.join(dataDir, 'secret.json');
  const secret = loadJson(secretFile, null) || {};
  if (!secret.pairCode) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    secret.pairCode = Array.from(crypto.randomBytes(8), (b) => abc[b % abc.length]).join('');
    secret.sessions = [];
    fs.writeFileSync(secretFile, JSON.stringify(secret, null, 1));
  }
  const hostOk = new Set(['localhost', '127.0.0.1', '[::1]', ...(config.allowedHosts || []), ...allowedHosts]);
  if (lan) { lanAddresses().forEach((a) => hostOk.add(a)); hostOk.add(os.hostname().toLowerCase()); hostOk.add(`${os.hostname().toLowerCase()}.local`); }
  const failures = new Map();

  const hostname = (h = '') => h.replace(/:\d+$/, '').toLowerCase();
  const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length === 2));
  const authed = (req) => {
    if (!lan || isLoopback(req.socket.remoteAddress)) return true;
    const tok = cookies(req).aiteam;
    return !!tok && (secret.sessions || []).includes(sha(tok));
  };

  const send = (res, status, body, headers = {}) => {
    const isStr = typeof body === 'string' || Buffer.isBuffer(body);
    res.writeHead(status, {
      'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    });
    res.end(isStr ? body : JSON.stringify(body));
  };

  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1_000_000) { reject(Object.assign(new Error('요청이 너무 커요.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(Object.assign(new Error('JSON 형식이 아니에요.'), { status: 400 })); }
    });
    req.on('error', reject);
  });

  const state = () => ({
    providers: team.providerList(),
    messages: store.data.messages.slice(-400),
    routines: store.data.routines,
    approvals: store.data.approvals,
    today: new Date().toLocaleDateString('sv-SE'),
    lan,
    serverTime: Date.now(),
  });

  function serveStatic(req, res, urlPath) {
    let rel = urlPath === '/' ? '/index.html' : urlPath;
    if (rel === '/pair') rel = '/pair.html';
    const file = path.normalize(path.join(PUBLIC, decodeURIComponent(rel)));
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, '금지');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, '없음');
      const headers = {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      };
      if (file.endsWith('.html')) {
        headers['Content-Security-Policy'] = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'";
        headers['X-Frame-Options'] = 'DENY';
      }
      res.writeHead(200, headers);
      res.end(buf);
    });
  }

  const routes = [
    ['GET', /^\/api\/state$/, () => state()],
    ['POST', /^\/api\/messages$/, (b) => team.sendUserMessage({ text: b.text, to: b.to })],
    ['POST', /^\/api\/messages\/([\w-]+)\/retry$/, (b, m) => team.retry(m[1])],
    ['POST', /^\/api\/messages\/([\w-]+)\/approval$/, (b, m) => team.approvalFromMessage(m[1])],
    ['POST', /^\/api\/providers\/refresh$/, async () => { await team.refreshDetect(); return team.providerList(); }],
    ['POST', /^\/api\/providers\/(\w+)\/test$/, async (b, m) => ({ result: await team.testMember(m[1]), providers: team.providerList() })],
    ['POST', /^\/api\/routines$/, (b) => team.createRoutine(b)],
    ['PATCH', /^\/api\/routines\/([\w-]+)$/, (b, m) => team.updateRoutine(m[1], b)],
    ['DELETE', /^\/api\/routines\/([\w-]+)$/, (b, m) => { team.deleteRoutine(m[1]); return { ok: true }; }],
    ['POST', /^\/api\/routines\/([\w-]+)\/run$/, (b, m) => team.runRoutine(m[1])],
    ['PATCH', /^\/api\/approvals\/([\w-]+)$/, (b, m) => team.decide(m[1], b.status)],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    // DNS 리바인딩 방지: 허용한 주소로 들어온 요청만 받는다.
    if (!hostOk.has(hostname(req.headers.host))) return send(res, 421, '허용되지 않은 주소로 접속했어요.');

    // 다른 웹사이트가 몰래 요청하는 것(CSRF) 방지: 상태를 바꾸는 요청은 같은 출처만
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      let sameOrigin = true;
      if (origin) { try { sameOrigin = new URL(origin).host === req.headers.host; } catch { sameOrigin = false; } }
      if (!sameOrigin) return send(res, 403, { error: '다른 사이트에서 온 요청은 받지 않아요.' });
    }

    // 같은 Wi-Fi 기기 연결(접속 코드)
    if (url.pathname === '/api/pair' && req.method === 'POST') {
      const ip = req.socket.remoteAddress;
      const f = failures.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - f.t > 10 * 60000) { f.n = 0; f.t = Date.now(); }
      if (f.n >= 8) return send(res, 429, { error: '시도가 너무 많아요. 10분 뒤 다시 하세요.' });
      const body = await readBody(req).catch(() => ({}));
      const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== secret.pairCode.length || !crypto.timingSafeEqual(Buffer.from(code), Buffer.from(secret.pairCode))) {
        f.n++; failures.set(ip, f);
        return send(res, 401, { error: '접속 코드가 맞지 않아요.' });
      }
      const tok = crypto.randomBytes(32).toString('hex');
      secret.sessions = [...(secret.sessions || []), sha(tok)].slice(-20);
      fs.writeFileSync(secretFile, JSON.stringify(secret, null, 1));
      return send(res, 200, { ok: true }, { 'Set-Cookie': `aiteam=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
    }

    if (!authed(req)) {
      if (url.pathname.startsWith('/api/')) return send(res, 401, { error: '접속 코드가 필요해요.', pair: true });
      if (['/pair', '/pair.html', '/app.css', '/pair.js', '/icon.svg', '/manifest.webmanifest'].includes(url.pathname)) return serveStatic(req, res, url.pathname);
      res.writeHead(302, { Location: '/pair' });
      return res.end();
    }

    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`event: hello\ndata: ${JSON.stringify({ serverTime: Date.now() })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }

    if (url.pathname.startsWith('/api/')) {
      // JSON 만 받는다(일반 HTML 폼으로는 보낼 수 없게)
      if (req.method !== 'GET' && !/^application\/json/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'JSON 으로 보내 주세요.' });
      for (const [method, re, fn] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) {
          try {
            const body = method === 'GET' ? {} : await readBody(req);
            return send(res, 200, await fn(body, m));
          } catch (err) {
            return send(res, err.status || 500, { error: err.message });
          }
        }
      }
      return send(res, 404, { error: '없는 주소' });
    }

    if (req.method !== 'GET') return send(res, 405, '허용되지 않음');
    return serveStatic(req, res, url.pathname);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => { console.error(err); if (!res.headersSent) send(res, 500, { error: '서버 오류' }); });
  });
  const ping = setInterval(() => broadcast('ping', Date.now()), 20000);
  ping.unref();

  return {
    server, team, store, config, secret, interrupted,
    close() {
      clearInterval(ping);
      team.stopScheduler();
      for (const c of clients) c.end();
      store.flush();
      return new Promise((r) => server.close(() => r()));
    },
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const lan = argv.includes('--lan');
  const portArg = argv.find((a) => a.startsWith('--port='));
  const port = Number(portArg?.split('=')[1] || process.env.PORT || 8787);
  const app = createApp({ lan, ...(process.env.AITEAM_DATA_DIR ? { dataDir: path.resolve(process.env.AITEAM_DATA_DIR) } : {}) });
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  app.server.listen(port, host, async () => {
    console.log('\n  AI 팀 대시보드');
    console.log(`  · 이 PC:      http://localhost:${port}`);
    if (lan) {
      for (const a of lanAddresses()) console.log(`  · 같은 Wi-Fi: http://${a}:${port}`);
      console.log(`  · 갤럭시 접속 코드: ${app.secret.pairCode}`);
    } else {
      console.log('  · 갤럭시에서 쓰려면 npm run lan 으로 켜세요.');
    }
    if (app.interrupted) console.log(`  · 지난번 종료 때 끊긴 답변 ${app.interrupted}건을 "중단됨"으로 표시했어요.`);
    console.log('  · 끄기: Ctrl+C\n');
    await app.team.refreshDetect();
    for (const p of app.team.providerList()) console.log(`  [${p.name}] ${p.status.label}${p.command ? ` (${p.command}${p.commandFound ? '' : ' 없음'})` : ''}`);
    app.team.startScheduler(Number(process.env.AITEAM_TICK_MS) || 30000);
  });
  const stop = async () => { await app.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
