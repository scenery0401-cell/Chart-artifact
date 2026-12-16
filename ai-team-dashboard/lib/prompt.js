// 팀원에게 보낼 프롬프트 만들기, @멘션 해석, 오류 분류.

export function systemText(member, team) {
  const others = team.filter((m) => m.id !== member.id).map((m) => m.name).join(', ');
  return [
    `당신은 사용자의 개인 AI 팀 대시보드에 있는 팀원 "${member.name}"입니다(담당: ${member.role}).`,
    `다른 팀원: ${others}. 사용자는 "나"로 표시됩니다.`,
    '한국어로, 채팅에 맞게 간결하게 답하세요.',
    'SNS 게시, 결제, 메일 발송, 파일 수정 같은 외부 작업은 직접 하지 말고 초안이나 제안으로만 답하세요. 실행은 사용자가 승인한 뒤 직접 합니다.',
  ].join('\n');
}

const MAX_TURN_CHARS = 1500;
const clip = (s, n = MAX_TURN_CHARS) => (s.length > n ? `${s.slice(0, n)}…(생략)` : s);

/**
 * 이 팀원과 나눈 최근 대화(나 → 이 팀원/전체, 이 팀원 → 나)만 맥락으로 넣는다.
 * 다른 팀원의 답은 넣지 않는다(같은 질문 비교가 서로 영향받지 않게).
 */
export function buildPrompt({ member, messages, current, maxTurns = 8 }) {
  const history = [];
  for (const m of messages) {
    if (m.id === current.id) break;
    if (m.from === 'me' && (m.targets || []).includes(member.id)) history.push(`나: ${clip(m.text)}`);
    else if (m.from === member.id && m.status === 'done' && m.text) history.push(`${member.name}: ${clip(m.text)}`);
  }
  const recent = history.slice(-maxTurns);
  const parts = [];
  if (recent.length) parts.push('[이전 대화]', ...recent, '');
  parts.push('[새 메시지]', `나: ${current.text}`);
  return parts.join('\n');
}

const ALIASES = {
  gpt: ['gpt', 'chatgpt', '지피티', '챗gpt'],
  gemini: ['gemini', '제미나이', '제미니'],
  claude: ['claude', '클로드'],
  muse: ['muse', '뮤즈', 'meta'],
  all: ['all', '전체', '모두', 'everyone'],
};

/** 본문에서 @멘션을 찾아 대상 id 목록을 돌려준다. 'all' 이 있으면 ['all']. */
export function parseMentions(text) {
  const found = new Set();
  const re = /@([0-9A-Za-z가-힣]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const word = m[1].toLowerCase();
    for (const [id, names] of Object.entries(ALIASES)) {
      if (names.some((n) => word === n || word.startsWith(n))) { found.add(id); break; }
    }
  }
  if (found.has('all')) return ['all'];
  return [...found];
}

/** CLI 실행 결과를 사람이 읽을 오류로 분류한다. 원문 메시지는 그대로 보여 준다. */
export function classifyError(text = '', { timedOut = false, spawnError = null } = {}) {
  if (spawnError && spawnError.code === 'ENOENT') return 'not_installed';
  if (timedOut) return 'timeout';
  const t = String(text);
  if (/not logged in|log ?in|sign ?in|unauthori[sz]ed|authenticat|auth method|credential|\b401\b|invalid api key|oauth|not eligible|expired/i.test(t)) return 'auth';
  if (/rate.?limit|quota|usage limit|\b429\b|too many requests|limit reached|exceeded/i.test(t)) return 'quota';
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|network|getaddrinfo|socket hang up|\b403\b/i.test(t)) return 'network';
  return 'failed';
}

export const ERROR_LABEL = {
  not_installed: '미설치',
  auth: '로그인 필요',
  quota: '사용량 한도',
  timeout: '시간 초과',
  network: '네트워크 오류',
  config: '설정 오류',
  failed: '실패',
};
