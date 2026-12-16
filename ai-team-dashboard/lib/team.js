// 팀 채팅·연결 상태·루틴·승인 대기 로직.
// 원칙: '연결됨'은 대시보드가 실제 답변을 받은 뒤에만. 실패는 원문 오류 그대로. 외부 작업은 실행하지 않음.
import { MEMBERS, callMember, detect } from './providers.js';
import { buildPrompt, systemText, parseMentions, ERROR_LABEL } from './prompt.js';
import { newId } from './store.js';

const CLI_IDS = MEMBERS.filter((m) => m.kind === 'cli').map((m) => m.id);
// '전체'로 보낼 때 포함하는 상태. 미지원·미설치·로그인 필요는 뺀다.
const BROADCAST_OK = new Set(['connected', 'unverified', 'error']);
// 한 명에게 직접 보낼 때 빼는 상태(로그인 필요는 사용자가 방금 로그인했을 수 있어 시도한다).
const DIRECT_SKIP = new Set(['unsupported', 'not_installed']);

export const ymd = (d = new Date()) => d.toLocaleDateString('sv-SE');
const hm = (d = new Date()) => d.toTimeString().slice(0, 5);

export class Team {
  constructor({ store, config, workDir, broadcast = () => {}, call = callMember, detectFn = detect }) {
    this.store = store;
    this.config = config;
    this.workDir = workDir;
    this.broadcast = broadcast;
    this.call = call;
    this.detectFn = detectFn;
    this.detects = {};
    this.queues = {};
    this.timer = null;
  }

  get data() { return this.store.data; }
  member(id) { return MEMBERS.find((m) => m.id === id); }

  // ---------- 연결 상태 ----------
  async refreshDetect(ids = CLI_IDS) {
    await Promise.all(ids.map(async (id) => {
      try { this.detects[id] = await this.detectFn(id, this.config); } catch (err) { this.detects[id] = { found: null, error: err.message, checkedAt: Date.now() }; }
    }));
    this.broadcast('providers', this.providerList());
  }

  status(id) {
    const m = this.member(id);
    if (m.kind !== 'cli') return { code: 'unsupported', label: '미지원', detail: m.loginHint };
    const d = this.detects[id];
    const last = this.data.providers[id]?.last;
    if (d && d.found === false) return { code: 'not_installed', label: '미설치', detail: `${d.command} 명령을 찾지 못했어요. ${m.loginHint}` };
    if (d && d.loggedIn === false && (!last || d.checkedAt > last.ts)) return { code: 'needs_login', label: '로그인 필요', detail: m.loginHint };
    if (!last) return { code: 'unverified', label: '확인 전', detail: '아직 이 대시보드에서 답변을 받은 적이 없어요. 연결 테스트를 눌러 보세요.' };
    if (last.ok) return { code: 'connected', label: '연결됨', detail: '' };
    if (last.kind === 'auth') return { code: 'needs_login', label: '로그인 필요', detail: `${last.message}\n→ ${m.loginHint}` };
    if (last.kind === 'not_installed') return { code: 'not_installed', label: '미설치', detail: last.message };
    return { code: 'error', label: ERROR_LABEL[last.kind] || '오류', detail: last.message };
  }

  providerList() {
    return MEMBERS.map((m) => {
      const d = this.detects[m.id] || {};
      const p = this.data.providers[m.id] || {};
      return {
        id: m.id, name: m.name, short: m.short, color: m.color, role: m.role, service: m.service,
        appUrl: m.appUrl, kind: m.kind, loginHint: m.loginHint,
        // 실제로 쓰는 CLI 를 그대로 보여 준다(구 Gemini CLI 는 개인 Google 로그인을 더 이상 받지 않음)
        via: m.id === 'gemini' && d.command === 'gemini' ? 'Gemini CLI (API 키·회사 Code Assist 전용)' : m.via,
        command: d.command || null, commandFound: d.found ?? null, loggedIn: d.loggedIn ?? null,
        status: this.status(m.id),
        lastOkAt: p.lastOkAt || null,
        lastTest: p.lastTest || null,
      };
    });
  }

  record(id, res, { test = false } = {}) {
    const p = this.data.providers[id] || {};
    const ts = Date.now();
    p.last = { ok: !!res.ok, ts, kind: res.ok ? null : res.kind, message: res.ok ? '' : String(res.message).slice(0, 800), durationMs: res.durationMs || null };
    if (res.ok) p.lastOkAt = ts;
    if (test) p.lastTest = { ts, ok: !!res.ok, answer: res.ok ? res.text.slice(0, 300) : null, error: res.ok ? null : String(res.message).slice(0, 300), kind: res.kind || null, durationMs: res.durationMs || null };
    this.data.providers[id] = p;
    this.store.save();
    this.broadcast('providers', this.providerList());
  }

  // ---------- 채팅 ----------
  resolveTargets(text, to = 'all') {
    const mentions = parseMentions(text);
    const requested = mentions.length ? mentions : [to || 'all'];
    const skipped = [];
    let targets = [];
    let mode = 'direct';
    if (requested.includes('all')) {
      mode = 'all';
      for (const m of MEMBERS) {
        const st = this.status(m.id);
        if (BROADCAST_OK.has(st.code)) targets.push(m.id);
        else skipped.push({ id: m.id, code: st.code, label: st.label });
      }
    } else {
      for (const id of requested) {
        if (!this.member(id)) continue;
        const st = this.status(id);
        if (DIRECT_SKIP.has(st.code)) skipped.push({ id, code: st.code, label: st.label });
        else targets.push(id);
      }
    }
    targets = [...new Set(targets)];
    return { targets, skipped, mode, mentioned: mentions.length > 0 };
  }

  push(msg) {
    this.data.messages.push(msg);
    this.store.save();
    this.broadcast('message', msg);
    return msg;
  }

  update(msg, patch) {
    Object.assign(msg, patch);
    this.store.save();
    this.broadcast('message', msg);
  }

  sendUserMessage({ text, to = 'all' }) {
    const clean = String(text || '').trim();
    if (!clean) throw Object.assign(new Error('메시지가 비어 있어요.'), { status: 400 });
    if (clean.length > 8000) throw Object.assign(new Error('메시지가 너무 길어요(8,000자까지).'), { status: 400 });
    const { targets, skipped, mode } = this.resolveTargets(clean, to);
    const user = this.push({ id: newId('m'), ts: Date.now(), from: 'me', to: mode === 'all' ? 'all' : targets.join(',') || to, mode, targets, text: clean, status: 'sent' });
    if (skipped.length) {
      const names = skipped.map((s) => `${this.member(s.id).name}(${s.label})`).join(', ');
      this.push({ id: newId('m'), ts: Date.now(), from: 'system', replyTo: user.id, text: `보내지 않음: ${names}`, skipped, status: 'done' });
    }
    if (!targets.length && !skipped.length) {
      this.push({ id: newId('m'), ts: Date.now(), from: 'system', replyTo: user.id, text: '받을 팀원이 없어요.', status: 'done' });
    }
    const replies = targets.map((id) => {
      const reply = this.push({ id: newId('m'), ts: Date.now(), from: id, to: 'me', replyTo: user.id, text: '', status: 'queued' });
      this.enqueue(id, () => this.#runReply(reply, user));
      return reply;
    });
    return { message: user, replies, skipped };
  }

  enqueue(id, job) {
    const prev = this.queues[id] || Promise.resolve();
    const next = prev.then(job, job).catch((err) => console.error(`[team] ${id} 작업 오류`, err));
    this.queues[id] = next;
    return next;
  }

  async #runReply(reply, user) {
    const member = this.member(reply.from);
    this.update(reply, { status: 'pending', startedAt: Date.now() });
    const prompt = buildPrompt({ member, messages: this.data.messages, current: user });
    const res = await this.call(member.id, { system: systemText(member, MEMBERS), prompt, config: this.config, workDir: this.workDir });
    this.record(member.id, res);
    if (res.ok) this.update(reply, { status: 'done', text: res.text, model: res.model || '', durationMs: res.durationMs || null, error: null, errorKind: null, doneAt: Date.now() });
    else this.update(reply, { status: 'error', text: '', error: res.message, errorKind: res.kind, doneAt: Date.now() });
    this.broadcast('reply', { id: reply.id, from: reply.from, ok: !!res.ok });
  }

  retry(replyId) {
    const reply = this.data.messages.find((m) => m.id === replyId);
    if (!reply || reply.status !== 'error') throw Object.assign(new Error('다시 시도할 수 있는 답변이 아니에요.'), { status: 400 });
    const user = this.data.messages.find((m) => m.id === reply.replyTo);
    if (!user) throw Object.assign(new Error('원래 질문을 찾지 못했어요.'), { status: 404 });
    this.update(reply, { status: 'queued', error: null, errorKind: null, ts: reply.ts });
    this.enqueue(reply.from, () => this.#runReply(reply, user));
    return reply;
  }

  async testMember(id) {
    const member = this.member(id);
    if (!member) throw Object.assign(new Error('알 수 없는 팀원'), { status: 404 });
    if (member.kind !== 'cli') {
      return { ok: false, kind: 'config', message: member.loginHint };
    }
    await this.refreshDetect([id]);
    return this.enqueue(id, async () => {
      const res = await this.call(id, {
        system: systemText(member, MEMBERS),
        prompt: '대시보드 연결 테스트입니다. "연결 확인"이라고만 짧게 답해 주세요.',
        config: this.config, workDir: this.workDir,
      });
      this.record(id, res, { test: true });
      return res;
    });
  }

  // ---------- 루틴 ----------
  createRoutine({ title, owner, prompt = '', time = '' }) {
    if (!String(title || '').trim()) throw Object.assign(new Error('제목을 입력하세요.'), { status: 400 });
    if (!this.member(owner)) throw Object.assign(new Error('담당 팀원을 고르세요.'), { status: 400 });
    const r = {
      id: newId('r'), title: String(title).trim().slice(0, 120), owner, prompt: String(prompt).trim().slice(0, 4000),
      schedule: null, enabled: true, status: 'todo', note: '', statusDate: ymd(), createdAt: Date.now(),
      lastRunAt: null, lastScheduledDate: null,
    };
    this.#applySchedule(r, time);
    this.data.routines.push(r);
    this.#routinesChanged();
    return r;
  }

  #applySchedule(r, time) {
    if (time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      r.schedule = { type: 'daily', time };
      // 이미 지난 시각으로 만들면 오늘은 돌리지 않는다(만들자마자 실행되는 놀람 방지).
      if (hm() >= time) r.lastScheduledDate = ymd();
    } else {
      r.schedule = null;
    }
  }

  updateRoutine(id, patch = {}) {
    const r = this.data.routines.find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('루틴을 찾지 못했어요.'), { status: 404 });
    if ('title' in patch && String(patch.title).trim()) r.title = String(patch.title).trim().slice(0, 120);
    if ('prompt' in patch) r.prompt = String(patch.prompt).trim().slice(0, 4000);
    if ('owner' in patch && this.member(patch.owner)) r.owner = patch.owner;
    if ('enabled' in patch) r.enabled = !!patch.enabled;
    if ('time' in patch) this.#applySchedule(r, patch.time);
    if ('status' in patch && ['todo', 'blocked', 'done', 'review'].includes(patch.status)) {
      r.status = patch.status;
      r.statusDate = ymd();
      if (patch.status !== 'blocked') r.note = '';
    }
    if ('note' in patch) r.note = String(patch.note).slice(0, 300);
    this.#routinesChanged();
    return r;
  }

  deleteRoutine(id) {
    const i = this.data.routines.findIndex((x) => x.id === id);
    if (i < 0) throw Object.assign(new Error('루틴을 찾지 못했어요.'), { status: 404 });
    this.data.routines.splice(i, 1);
    this.#routinesChanged();
  }

  #routinesChanged() {
    this.store.save();
    this.broadcast('routines', this.data.routines);
  }

  runRoutine(id, { scheduled = false } = {}) {
    const r = this.data.routines.find((x) => x.id === id);
    if (!r) throw Object.assign(new Error('루틴을 찾지 못했어요.'), { status: 404 });
    if (r.status === 'running') return r;
    const member = this.member(r.owner);
    if (!r.prompt) {
      r.status = 'blocked'; r.note = '실행할 내용(요청 문장)이 비어 있어요.';
      this.#routinesChanged();
      return r;
    }
    const st = this.status(r.owner);
    if (DIRECT_SKIP.has(st.code)) {
      r.status = 'blocked';
      r.note = `${member.name}: ${st.label} — 대시보드에서 실행할 수 없어 직접 처리해야 해요.`;
      this.#routinesChanged();
      return r;
    }
    r.status = 'running'; r.note = scheduled ? '예약 시간이 되어 실행 중' : '실행 중'; r.lastRunAt = Date.now();
    this.#routinesChanged();
    this.enqueue(r.owner, async () => {
      const prompt = [
        `[루틴 업무] ${r.title}`,
        r.prompt,
        '',
        '결과는 사용자가 "승인 대기"에서 확인·승인한 뒤 직접 사용합니다. 바로 쓸 수 있는 초안으로 답하세요.',
      ].join('\n');
      const res = await this.call(r.owner, { system: systemText(member, MEMBERS), prompt, config: this.config, workDir: this.workDir });
      this.record(r.owner, res);
      if (res.ok) {
        const a = { id: newId('a'), ts: Date.now(), title: r.title, owner: r.owner, content: res.text, source: { type: 'routine', routineId: r.id, scheduled }, status: 'pending', decidedAt: null };
        this.data.approvals.push(a);
        r.status = 'review'; r.note = '결과가 승인 대기에 올라왔어요.'; r.statusDate = ymd();
        this.store.save();
        this.broadcast('approvals', this.data.approvals);
        this.broadcast('approval-new', { id: a.id, title: a.title, owner: a.owner });
      } else {
        r.status = 'blocked'; r.note = `${ERROR_LABEL[res.kind] || '실패'}: ${String(res.message).slice(0, 200)}`; r.statusDate = ymd();
      }
      this.#routinesChanged();
    });
    return r;
  }

  // ---------- 승인 대기 ----------
  approvalFromMessage(messageId) {
    const msg = this.data.messages.find((m) => m.id === messageId);
    if (!msg || msg.status !== 'done' || !this.member(msg.from)) throw Object.assign(new Error('승인 대기로 보낼 수 있는 답변이 아니에요.'), { status: 400 });
    const exists = this.data.approvals.find((a) => a.source?.messageId === messageId);
    if (exists) return exists;
    const user = this.data.messages.find((m) => m.id === msg.replyTo);
    const a = {
      id: newId('a'), ts: Date.now(), title: user ? user.text.slice(0, 60) : `${this.member(msg.from).name} 답변`,
      owner: msg.from, content: msg.text, source: { type: 'chat', messageId }, status: 'pending', decidedAt: null,
    };
    this.data.approvals.push(a);
    this.store.save();
    this.broadcast('approvals', this.data.approvals);
    return a;
  }

  // 승인·반려는 기록만 한다. 승인해도 게시·발송 같은 외부 작업은 실행하지 않는다.
  decide(id, decision) {
    const a = this.data.approvals.find((x) => x.id === id);
    if (!a) throw Object.assign(new Error('항목을 찾지 못했어요.'), { status: 404 });
    if (!['approved', 'rejected', 'pending'].includes(decision)) throw Object.assign(new Error('잘못된 결정'), { status: 400 });
    a.status = decision;
    a.decidedAt = decision === 'pending' ? null : Date.now();
    if (a.source?.type === 'routine') {
      const r = this.data.routines.find((x) => x.id === a.source.routineId);
      if (r) {
        if (decision === 'approved') { r.status = 'done'; r.note = '승인됨 — 게시·실행은 직접 하세요.'; }
        else if (decision === 'rejected') { r.status = 'todo'; r.note = '반려됨'; }
        else { r.status = 'review'; r.note = '결과가 승인 대기에 올라왔어요.'; }
        r.statusDate = ymd();
        this.broadcast('routines', this.data.routines);
      }
    }
    this.store.save();
    this.broadcast('approvals', this.data.approvals);
    return a;
  }

  // ---------- 예약 실행 ----------
  tick(now = new Date()) {
    const today = ymd(now);
    const t = hm(now);
    let changed = false;
    for (const r of this.data.routines) {
      if (r.status === 'done' && r.statusDate !== today) { r.status = 'todo'; r.note = ''; r.statusDate = today; changed = true; }
      if (r.enabled !== false && r.schedule?.time && r.lastScheduledDate !== today && t >= r.schedule.time) {
        r.lastScheduledDate = today;
        changed = true;
        this.runRoutine(r.id, { scheduled: true });
      }
    }
    if (changed) this.#routinesChanged();
  }

  startScheduler(intervalMs = 30000) {
    this.stopScheduler();
    this.tick();
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stopScheduler() { clearInterval(this.timer); this.timer = null; }
}
