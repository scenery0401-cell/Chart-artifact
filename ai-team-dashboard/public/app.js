// AI 팀 대시보드 화면. 모델 답변·사용자 입력은 전부 textContent 로만 넣는다(HTML 해석 안 함).
'use strict';

const S = {
  providers: [], messages: [], routines: [], approvals: [], today: '', lan: false,
  view: 'chat', approvalFilter: 'pending', openMember: null,
  testing: new Set(),
};
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'vars') for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}

const VIEWS = {
  chat: ['팀 채팅', 'GPT · Gemini · Claude · Muse 와 주고받는 대화 — 실제 답변만 표시해요'],
  routines: ['루틴 업무', '담당별 할 일과 예약 실행 — 결과는 승인 대기로만 올라가요'],
  approvals: ['승인 대기', '게시·발송 전에 내가 확인하는 곳 — 자동 실행 없음'],
};
const R_STATUS = { todo: '대기', running: '실행 중', review: '승인 대기', blocked: '막힘', done: '완료' };
const member = (id) => S.providers.find((p) => p.id === id);
const time = (ts) => new Date(ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
const dateTime = (ts) => new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const fine = matchMedia('(pointer: fine)');

function toast(text, ms = 3200) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.pair) { location.href = '/pair'; throw new Error('접속 코드 필요'); }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { class: 'sr' });
    ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('복사했어요.');
}

// ---------- 화면 전환 ----------
function setView(view, push = true) {
  if (!VIEWS[view]) view = 'chat';
  S.view = view;
  $$('.view').forEach((v) => { v.hidden = v.dataset.view !== view; });
  $$('[data-view]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-current', b.dataset.view === view ? 'page' : 'false'); });
  $('#view-title').textContent = VIEWS[view][0];
  $('#view-sub').textContent = VIEWS[view][1];
  if (push && location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  if (view === 'chat') scrollToBottom(true);
}

// ---------- 팀원 / 연결 상태 ----------
function chip(code, label) { return h('span', { class: 'chip', dataset: { code }, text: label }); }
function avatar(p, cls = '') { return h('div', { class: `avatar ${cls}`, vars: { '--c': p.color }, 'aria-hidden': 'true', text: p.short }); }

async function testMember(id) {
  S.testing.add(id);
  renderMembers();
  try {
    const r = await api(`/api/providers/${id}/test`, { method: 'POST', body: {} });
    S.providers = r.providers;
    const p = member(id);
    toast(r.result.ok ? `${p.name}: 실제 답변을 받았어요 → 연결됨` : `${p.name}: ${p.status.label}`);
  } catch (err) {
    toast(err.message);
  } finally {
    S.testing.delete(id);
    renderProviders();
  }
}

function memberBody(p) {
  const st = p.status;
  const frag = [];
  frag.push(h('div', { class: 'm-via', text: p.via + (p.command ? ` · ${p.command}${p.commandFound === false ? ' 없음' : ''}` : '') }));
  if (st.detail && st.code !== 'connected') frag.push(h('div', { class: `m-detail ${['error', 'needs_login'].includes(st.code) ? 'bad' : ''}`, title: st.detail, text: st.detail }));
  if (st.code === 'connected' && p.lastOkAt) frag.push(h('div', { class: 'm-detail', text: `마지막 실제 답변 ${dateTime(p.lastOkAt)}` }));
  if (p.lastTest) {
    frag.push(h('div', { class: `m-test ${p.lastTest.ok ? '' : 'bad'}` ,
      text: p.lastTest.ok
        ? `연결 테스트 답변 (${dateTime(p.lastTest.ts)}, ${(p.lastTest.durationMs / 1000).toFixed(1)}초): “${p.lastTest.answer}”`
        : `연결 테스트 실패 (${dateTime(p.lastTest.ts)}): ${p.lastTest.error}` }));
  }
  const actions = h('div', { class: 'm-actions' });
  if (p.kind === 'cli') {
    const busy = S.testing.has(p.id);
    actions.append(h('button', { class: 'btn', type: 'button', disabled: busy, onclick: () => testMember(p.id), text: busy ? '테스트 중…' : '연결 테스트' }));
  }
  actions.append(h('a', { class: 'btn', href: p.appUrl, target: '_blank', rel: 'noopener noreferrer', text: '앱에서 열기 ↗' }));
  frag.push(actions);
  return frag;
}

function renderMembers() {
  const box = $('#members');
  box.replaceChildren();
  const me = h('div', { class: 'member' },
    h('div', { class: 'avatar me', text: '나', 'aria-hidden': 'true' }),
    h('div', {}, h('div', { class: 'm-head' }, h('span', { class: 'm-name', text: '나' })), h('div', { class: 'm-role', text: '최종 승인' })));
  box.append(me);
  for (const p of S.providers) {
    const row = h('div', { class: `member ${S.openMember === p.id ? 'open' : ''}`, dataset: { id: p.id } },
      avatar(p),
      h('div', {},
        h('div', { class: 'm-head' }, h('span', { class: 'm-name', text: p.name }), chip(p.status.code, p.status.label)),
        h('div', { class: 'm-role', text: p.role }),
        ...memberBody(p)));
    row.addEventListener('click', (e) => {
      if (fine.matches || e.target.closest('a,button')) return;
      S.openMember = S.openMember === p.id ? null : p.id;
      renderMembers();
    });
    box.append(row);
  }
  box.append(h('div', { class: 'members-foot' },
    h('span', { text: '‘연결됨’은 이 대시보드에서 실제 답변을 받은 서비스만 표시해요.' }),
    h('button', { class: 'btn', type: 'button', onclick: refreshProviders, text: '상태 새로고침' })));
  // 휴대폰: 팀원 칩을 누르면 아래에 상세가 펼쳐진다
  $('#member-sheet')?.remove();
  if (!fine.matches && S.openMember && member(S.openMember)) {
    const p = member(S.openMember);
    const sheet = h('div', { class: 'card member-sheet', id: 'member-sheet' },
      h('div', { class: 'm-head' }, h('span', { class: 'm-name', text: `${p.name} · ${p.role}` }), chip(p.status.code, p.status.label)),
      ...memberBody(p));
    box.after(sheet);
  }
}

async function refreshProviders() {
  try {
    S.providers = await api('/api/providers/refresh', { method: 'POST', body: {} });
    renderProviders();
    toast('연결 상태를 다시 확인했어요.');
  } catch (err) { toast(err.message); }
}

function renderSideStatus() {
  $('#side-status').replaceChildren(...S.providers.map((p) =>
    h('li', {}, h('span', { text: p.name }), chip(p.status.code, p.status.label))));
}

function renderProgress() {
  $('#side-progress').replaceChildren(...S.providers.map((p) => {
    const mine = S.routines.filter((r) => r.owner === p.id);
    const done = mine.filter((r) => r.status === 'done' && r.statusDate === S.today).length;
    const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
    return h('li', {}, h('span', { text: p.name }), h('div', { class: 'bar', vars: { '--p': `${pct}%`, '--c': p.color } }, h('i')), h('span', { class: 'num', text: `${done}/${mine.length}` }));
  }));
}

function renderRecipients() {
  const sel = $('#to');
  const cur = sel.value || localStorage.getItem('aiteam.to') || 'all';
  sel.replaceChildren(h('option', { value: 'all', text: '전체' }), ...S.providers.map((p) =>
    h('option', { value: p.id, disabled: ['unsupported', 'not_installed'].includes(p.status.code), text: `${p.name}${['unsupported', 'not_installed'].includes(p.status.code) ? ` (${p.status.label})` : ''}` })));
  sel.value = [...sel.options].some((o) => o.value === cur && !o.disabled) ? cur : 'all';
  const owner = $('#routine-owner');
  const ocur = owner.value;
  owner.replaceChildren(...S.providers.map((p) => h('option', { value: p.id, text: `${p.name} — ${p.role}` })));
  if (ocur) owner.value = ocur;
  renderRoute();
}

// 받는 사람 미리보기: 누구에게 가고 누가 빠지는지 보내기 전에 보여 준다(서버 규칙과 동일).
const MENTION = { gpt: ['gpt', 'chatgpt', '지피티', '챗gpt'], gemini: ['gemini', '제미나이', '제미니'], claude: ['claude', '클로드'], muse: ['muse', '뮤즈', 'meta'], all: ['all', '전체', '모두', 'everyone'] };
function mentions(text) {
  const found = new Set();
  for (const m of text.matchAll(/@([0-9A-Za-z가-힣]+)/g)) {
    const w = m[1].toLowerCase();
    for (const [id, names] of Object.entries(MENTION)) if (names.some((n) => w === n || w.startsWith(n))) { found.add(id); break; }
  }
  return found.has('all') ? ['all'] : [...found];
}
function renderRoute() {
  const text = $('#input').value;
  const ms = mentions(text);
  const req = ms.length ? ms : [$('#to').value || 'all'];
  const go = []; const skip = [];
  if (req.includes('all')) {
    for (const p of S.providers) (['connected', 'unverified', 'error'].includes(p.status.code) ? go : skip).push(p);
  } else {
    for (const id of req) { const p = member(id); if (p) (['unsupported', 'not_installed'].includes(p.status.code) ? skip : go).push(p); }
  }
  const el = $('#route');
  el.replaceChildren();
  el.append(ms.length ? '@멘션 → ' : '→ ', h('b', { text: go.length ? go.map((p) => p.name).join(', ') : '받을 팀원 없음' }));
  if (skip.length) el.append(` · 제외: ${skip.map((p) => `${p.name}(${p.status.label})`).join(', ')}`);
}

function renderProviders() {
  renderMembers();
  renderSideStatus();
  renderRecipients();
  renderRoutines();
}

// ---------- 메시지 ----------
const msgEls = new Map();
const messagesBox = () => $('#messages');
const nearBottom = () => { const b = messagesBox(); return b.scrollHeight - b.scrollTop - b.clientHeight < 140; };
function scrollToBottom(force = false) {
  const b = messagesBox();
  if (force || nearBottom()) { b.scrollTop = b.scrollHeight; $('#jump').hidden = true; } else { $('#jump').hidden = false; }
}

function renderMessage(m) {
  if (m.from === 'system') {
    return h('div', { class: 'msg system', dataset: { id: m.id } }, h('div', { class: 'note', text: m.text }));
  }
  if (m.from === 'me') {
    const to = m.mode === 'all' ? '→ 전체' : (m.targets || []).map((t) => `@${member(t)?.name || t}`).join(' ');
    return h('div', { class: 'msg me', dataset: { id: m.id } },
      h('div', { class: 'msg-head' }, h('b', { text: '나' }), h('span', { class: 'to', text: to }), h('span', { text: time(m.ts) })),
      h('div', { class: 'bubble', text: m.text }));
  }
  const p = member(m.from) || { name: m.from, short: '?', color: '#888' };
  const head = h('div', { class: 'msg-head' }, h('b', { text: p.name }), h('span', { text: time(m.ts) }));
  if (m.status === 'done') {
    const meta = [m.model, m.durationMs ? `${(m.durationMs / 1000).toFixed(1)}초` : ''].filter(Boolean).join(' · ');
    if (meta) head.append(h('span', { class: 'meta', text: meta }));
  }
  let bubble; let actions = null;
  if (m.status === 'queued') bubble = h('div', { class: 'bubble waiting', text: '차례를 기다리는 중' });
  else if (m.status === 'pending') bubble = h('div', { class: 'bubble waiting', text: '답변 작성 중' });
  else if (m.status === 'error') {
    const label = { auth: '로그인 필요', not_installed: '미설치', quota: '사용량 한도', timeout: '시간 초과', network: '네트워크 오류', config: '설정 오류' }[m.errorKind] || '응답 실패';
    bubble = h('div', { class: 'bubble err' }, h('span', { class: 'err-label', text: `답변을 받지 못했어요 — ${label}` }), m.error || '');
    actions = h('div', { class: 'msg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => retry(m.id), text: '다시 시도' }));
  } else {
    bubble = h('div', { class: 'bubble', text: m.text });
    const sent = S.approvals.some((a) => a.source?.messageId === m.id);
    actions = h('div', { class: 'msg-actions' },
      h('button', { class: 'btn', type: 'button', onclick: () => copy(m.text), text: '복사' }),
      h('button', { class: 'btn', type: 'button', disabled: sent, onclick: () => toApproval(m.id), text: sent ? '승인 대기에 있음' : '승인 대기로' }));
  }
  return h('div', { class: 'msg', dataset: { id: m.id, from: m.from, status: m.status } }, avatar(p, 'sm'), h('div', { class: 'msg-body' }, head, bubble, actions));
}

function upsertMessage(m) {
  const i = S.messages.findIndex((x) => x.id === m.id);
  if (i >= 0) S.messages[i] = m; else S.messages.push(m);
  const stick = nearBottom();
  const el = renderMessage(m);
  const old = msgEls.get(m.id);
  if (old) old.replaceWith(el);
  else { $('#messages .empty')?.remove(); messagesBox().append(el); }
  msgEls.set(m.id, el);
  if (stick) scrollToBottom(true); else if (!old) $('#jump').hidden = false;
}

function renderAllMessages() {
  msgEls.clear();
  const box = messagesBox();
  box.replaceChildren();
  if (!S.messages.length) {
    box.append(h('div', { class: 'empty' },
      h('p', { text: '아직 대화가 없어요.' }),
      h('p', { text: '‘전체’로 보내면 연결된 팀원 모두에게 같은 질문이 가고, @Claude 처럼 부르면 그 팀원에게만 가요.' })));
    return;
  }
  for (const m of S.messages) { const el = renderMessage(m); msgEls.set(m.id, el); box.append(el); }
  scrollToBottom(true);
}

async function sendMessage(e) {
  e?.preventDefault();
  const input = $('#input');
  const text = input.value.trim();
  if (!text) return;
  const to = $('#to').value;
  // 입력창은 절대 비활성화하지 않는다. 보낸 글만 비우고, 실패하면 되돌린다.
  input.value = '';
  localStorage.removeItem('aiteam.draft');
  renderRoute();
  try {
    await api('/api/messages', { method: 'POST', body: { text, to } });
  } catch (err) {
    if (!input.value) { input.value = text; localStorage.setItem('aiteam.draft', text); renderRoute(); }
    toast(`보내지 못했어요: ${err.message}`);
  }
}

async function retry(id) {
  try { await api(`/api/messages/${id}/retry`, { method: 'POST', body: {} }); } catch (err) { toast(err.message); }
}
async function toApproval(id) {
  try { await api(`/api/messages/${id}/approval`, { method: 'POST', body: {} }); toast('승인 대기에 올렸어요.'); } catch (err) { toast(err.message); }
}

// ---------- 루틴 ----------
function renderRoutines() {
  const cols = $('#routine-cols');
  if (!cols) return;
  cols.replaceChildren(...S.providers.map((p) => {
    const mine = S.routines.filter((r) => r.owner === p.id);
    const col = h('div', { class: 'card col', vars: { '--c': p.color } },
      h('div', { class: 'col-head' }, avatar(p), h('div', {}, h('div', { class: 'm-name', text: p.name }), h('div', { class: 'm-role', text: p.role })), h('span', { class: 'chip', dataset: { code: p.status.code }, text: p.status.label })));
    if (!mine.length) col.append(h('div', { class: 'col-empty', text: '루틴 없음' }));
    for (const r of mine) {
      const shown = r.status === 'done' && r.statusDate !== S.today ? 'todo' : r.status;
      const sel = h('select', { 'aria-label': '상태 바꾸기', onchange: (e) => patchRoutine(r.id, { status: e.target.value }) },
        ...['todo', 'blocked', 'done'].map((s) => h('option', { value: s, text: R_STATUS[s], selected: s === shown })));
      if (!['todo', 'blocked', 'done'].includes(shown)) sel.prepend(h('option', { value: shown, text: R_STATUS[shown], selected: true, disabled: true }));
      col.append(h('div', { class: 'routine' },
        h('div', { class: 'r-head' }, h('div', { class: 'r-title', text: r.title }), chip(shown, R_STATUS[shown] || shown)),
        h('div', { class: 'r-meta', text: [r.schedule ? `매일 ${r.schedule.time} 예약` : '수동', r.lastRunAt ? `최근 실행 ${dateTime(r.lastRunAt)}` : ''].filter(Boolean).join(' · ') }),
        r.prompt ? h('div', { class: 'r-prompt', text: r.prompt }) : null,
        r.note ? h('div', { class: `r-note ${shown === 'blocked' ? 'bad' : ''}`, text: r.note }) : null,
        h('div', { class: 'r-actions' },
          r.prompt ? h('button', { class: 'btn', type: 'button', disabled: shown === 'running', onclick: () => runRoutine(r.id), text: shown === 'running' ? '실행 중…' : '지금 실행' }) : null,
          sel,
          h('button', { class: 'btn danger', type: 'button', onclick: () => deleteRoutine(r), text: '삭제' }))));
    }
    return col;
  }));
  renderProgress();
}

async function patchRoutine(id, body) { try { await api(`/api/routines/${id}`, { method: 'PATCH', body }); } catch (err) { toast(err.message); } }
async function runRoutine(id) { try { await api(`/api/routines/${id}/run`, { method: 'POST', body: {} }); toast('실행을 시작했어요. 결과는 승인 대기로 올라가요.'); } catch (err) { toast(err.message); } }
async function deleteRoutine(r) {
  if (!confirm(`‘${r.title}’ 루틴을 지울까요?`)) return;
  try { await api(`/api/routines/${r.id}`, { method: 'DELETE', body: {} }); } catch (err) { toast(err.message); }
}
async function addRoutine(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/routines', { method: 'POST', body: Object.fromEntries(f) });
    e.target.reset();
    $('#add-routine').open = false;
    toast('루틴을 추가했어요.');
  } catch (err) { toast(err.message); }
}

// ---------- 승인 대기 ----------
function renderApprovals() {
  const pending = S.approvals.filter((a) => a.status === 'pending');
  $$('[data-badge="approvals"]').forEach((b) => { b.textContent = pending.length; b.classList.toggle('has', pending.length > 0); });
  $$('.seg-btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.filter === S.approvalFilter)));
  const list = (S.approvalFilter === 'pending' ? pending : S.approvals.filter((a) => a.status !== 'pending')).slice().sort((a, b) => b.ts - a.ts);
  const box = $('#approvals');
  box.replaceChildren();
  if (!list.length) {
    box.append(h('div', { class: 'empty', text: S.approvalFilter === 'pending' ? '승인할 항목이 없어요. 채팅 답변의 ‘승인 대기로’ 버튼이나 루틴 실행 결과가 여기에 올라와요.' : '아직 처리한 항목이 없어요.' }));
    return;
  }
  for (const a of list) {
    const p = member(a.owner) || { name: a.owner, short: '?', color: '#888' };
    const src = a.source?.type === 'routine' ? (a.source.scheduled ? '루틴 · 예약 실행' : '루틴 · 수동 실행') : '채팅 답변';
    const decided = a.status !== 'pending' ? ` · ${a.status === 'approved' ? '승인' : '반려'} ${dateTime(a.decidedAt)}` : '';
    const actions = h('div', { class: 'a-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => copy(a.content), text: '복사' }));
    if (a.status === 'pending') {
      actions.prepend(
        h('button', { class: 'btn primary', type: 'button', onclick: () => decide(a.id, 'approved'), text: '승인' }),
        h('button', { class: 'btn danger', type: 'button', onclick: () => decide(a.id, 'rejected'), text: '반려' }));
    } else {
      actions.append(h('button', { class: 'btn', type: 'button', onclick: () => decide(a.id, 'pending'), text: '대기로 되돌리기' }));
    }
    box.append(h('div', { class: 'card approval' },
      h('div', { class: 'a-head' }, avatar(p, 'sm'),
        h('div', {}, h('div', { class: 'a-title', text: a.title }), h('div', { class: 'a-meta', text: `${p.name} · ${src} · ${dateTime(a.ts)}${decided}` })),
        a.status !== 'pending' ? chip(a.status === 'approved' ? 'done' : 'blocked', a.status === 'approved' ? '승인' : '반려') : null),
      h('div', { class: 'a-body', text: a.content }),
      actions));
  }
}
async function decide(id, status) {
  try {
    await api(`/api/approvals/${id}`, { method: 'PATCH', body: { status } });
    if (status === 'approved') toast('승인했어요. 게시·발송은 직접 해 주세요(자동 실행 없음).');
  } catch (err) { toast(err.message); }
}

// ---------- 알림 ----------
const notifySupported = () => 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext;
function renderNotifyBtn() {
  const btn = $('#notify-btn');
  const note = $('#notify-note');
  const mini = $('#notify-mini');
  mini.dataset.on = String(notifySupported() && Notification.permission === 'granted');
  mini.title = notifySupported() ? '알림 설정' : '이 주소에서는 알림을 쓸 수 없어요';
  if (!notifySupported()) {
    btn.textContent = '알림 사용 불가';
    note.textContent = window.isSecureContext ? '이 브라우저는 알림을 지원하지 않아요.' : '이 주소(http)는 브라우저가 알림을 막아요. PC의 localhost 에서 쓰거나 README의 휴대폰 알림 설정을 보세요.';
    return;
  }
  const on = Notification.permission === 'granted';
  btn.classList.toggle('on', on);
  btn.textContent = on ? '알림 켜짐 · 테스트' : Notification.permission === 'denied' ? '알림 차단됨' : '알림 켜기';
  note.textContent = on ? '창이 뒤에 있거나 다른 화면을 볼 때 답장·승인 대기를 알려 줘요(대시보드가 열려 있어야 해요).' : Notification.permission === 'denied' ? '브라우저 주소창의 사이트 설정에서 알림을 허용해 주세요.' : '답장이 오거나 예약 루틴 결과가 승인 대기에 올라오면 알려 줘요.';
}
async function notify(title, body, tag, view = 'chat') {
  if (!notifySupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification(title, { body: body.slice(0, 140), tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { view } });
  return true;
}
async function onNotifyBtn() {
  if (!notifySupported()) { toast($('#notify-note').textContent, 5000); return; }
  if (Notification.permission === 'default') await Notification.requestPermission();
  renderNotifyBtn();
  if (Notification.permission === 'granted') { await notify('AI 팀 알림 테스트', '알림이 잘 와요. 답장이 오면 이렇게 알려 드릴게요.', 'test'); }
}
const wantsNotice = (view) => document.hidden || !document.hasFocus() || S.view !== view;

// ---------- 실시간 ----------
let es;
function setLive(state, text) { $('#live').dataset.state = state; $('#live-text').textContent = text; }
async function loadState() {
  const st = await api('/api/state');
  Object.assign(S, { providers: st.providers, messages: st.messages, routines: st.routines, approvals: st.approvals, today: st.today, lan: st.lan });
  renderProviders();
  renderAllMessages();
  renderApprovals();
}
function connect() {
  es?.close();
  es = new EventSource('/api/events');
  es.addEventListener('hello', async () => { setLive('open', '실시간 연결됨'); try { await loadState(); } catch (err) { toast(err.message); } });
  es.addEventListener('message', (e) => upsertMessage(JSON.parse(e.data)));
  es.addEventListener('providers', (e) => { S.providers = JSON.parse(e.data); renderProviders(); });
  es.addEventListener('routines', (e) => { S.routines = JSON.parse(e.data); renderRoutines(); });
  es.addEventListener('approvals', (e) => {
    S.approvals = JSON.parse(e.data); renderApprovals();
    for (const m of S.messages) if (m.status === 'done' && m.from !== 'me' && m.from !== 'system') { const el = msgEls.get(m.id); if (el) { const n = renderMessage(m); el.replaceWith(n); msgEls.set(m.id, n); } }
  });
  es.addEventListener('reply', (e) => {
    const r = JSON.parse(e.data);
    const m = S.messages.find((x) => x.id === r.id);
    const p = member(r.from);
    if (m && p && wantsNotice('chat')) notify(r.ok ? `${p.name} 답장` : `${p.name} 응답 실패`, r.ok ? m.text : (m.error || ''), r.id, 'chat');
  });
  es.addEventListener('approval-new', (e) => {
    const a = JSON.parse(e.data);
    const p = member(a.owner);
    if (wantsNotice('approvals')) notify('승인 대기 도착', `${p?.name || ''} · ${a.title}`, a.id, 'approvals');
    else toast(`승인 대기에 새 항목: ${a.title}`);
  });
  es.onerror = () => setLive(es.readyState === EventSource.CLOSED ? 'closed' : 'connecting', '재연결 중…');
}

// ---------- 시작 ----------
function init() {
  $$('[data-view]').forEach((b) => { if (b.tagName === 'BUTTON') b.addEventListener('click', () => setView(b.dataset.view)); });
  $$('.seg-btn').forEach((b) => b.addEventListener('click', () => { S.approvalFilter = b.dataset.filter; renderApprovals(); }));
  const input = $('#input');
  input.value = localStorage.getItem('aiteam.draft') || '';
  input.addEventListener('input', () => { localStorage.setItem('aiteam.draft', input.value); renderRoute(); });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return; // 한글 조합 중 Enter 는 무시
    if (!fine.matches) return; // 휴대폰에서는 Enter = 줄바꿈, 전송은 버튼
    e.preventDefault();
    sendMessage();
  });
  $('#enter-hint').textContent = fine.matches ? 'Enter로 전송, Shift+Enter로 줄바꿈 · 한 서비스가 실패해도 다른 답변은 따로 와요' : '전송 버튼으로 보내요';
  if (!fine.matches) input.placeholder = '메시지 · @이름으로 한 명에게';
  $('#composer').addEventListener('submit', sendMessage);
  $('#to').addEventListener('change', (e) => { localStorage.setItem('aiteam.to', e.target.value); renderRoute(); });
  $('#jump').addEventListener('click', () => scrollToBottom(true));
  messagesBox().addEventListener('scroll', () => { if (nearBottom()) $('#jump').hidden = true; });
  $('#routine-form').addEventListener('submit', addRoutine);
  $('#notify-btn').addEventListener('click', onNotifyBtn);
  $('#notify-mini').addEventListener('click', onNotifyBtn);
  window.addEventListener('hashchange', () => setView(location.hash.slice(1), false));
  setView(location.hash.slice(1) || 'chat', false);
  renderNotifyBtn();
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.view) setView(e.data.view); });
  }
  connect();
  // 휴대폰이 잠들었다 깨면 SSE 가 끊겨 있을 수 있어 다시 붙는다
  document.addEventListener('visibilitychange', () => { if (!document.hidden && es.readyState === EventSource.CLOSED) connect(); });
}
init();
