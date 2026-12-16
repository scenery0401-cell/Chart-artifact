# AI 팀 대시보드 (개인용 · 로컬 전용)

GPT · Gemini · Claude · Meta Muse 를 한 화면에서 부르는 내 전용 대시보드.
**팀 채팅 / 루틴 업무 / 승인 대기** 세 화면으로 나뉘고, PC 브라우저와 같은 Wi-Fi 의 갤럭시에서 함께 씁니다.

- 사이트에 **API 키를 입력하지 않습니다.** 각 서비스의 **공식 CLI 에 내 구독 계정으로 한 번 로그인**한 것을 그대로 씁니다.
- 브라우저 쿠키·세션 토큰은 읽지 않습니다. 키를 대신 만들거나 결제하지 않습니다.
- **‘연결됨’은 이 대시보드에서 실제 답변을 받은 서비스만** 표시합니다. 못 받은 답은 CLI 가 낸 오류 원문을 그대로 보여 줍니다.
- 승인해도 SNS 게시·메일 발송 같은 **외부 작업은 실행하지 않습니다**(기록만 바뀌고, 내용은 복사해서 직접 올림).
- 인터넷에 공개 배포하지 않습니다. 기본은 이 PC(localhost)만, 갤럭시는 같은 Wi-Fi + 접속 코드로만 들어옵니다.

| PC (1920×1080) | 갤럭시 S24 화면 크기 (에뮬레이션) |
|---|---|
| ![PC 팀 채팅](docs/pc-chat.png) | ![갤럭시 팀 채팅](docs/galaxy-chat.png) |
| ![PC 루틴](docs/pc-routines.png) | ![갤럭시 승인 대기](docs/galaxy-approvals.png) |

---

## 1. 서비스별 결과 (2026-12-16 확인)

| 팀원 | 분류 | 이번에 실제로 확인한 것 | 쓰는 공식 경로 |
|---|---|---|---|
| **Claude** | ✅ **실제 연동 완료** | 대시보드에서 질문 → 실제 답변 수신(연결 테스트, @Claude 1:1, ‘전체’, 수동·**예약** 루틴, 갤럭시 화면). 새로고침 후에도 기록·상태 유지 | Claude Code CLI `claude -p` + Claude Pro/Max 구독 로그인 |
| **GPT** | 🟡 **연동 구현 완료 · 답변 미확인** (키·결제 불필요, 내 PC 에서 로그인 1번 필요) | 공식 Codex CLI 를 실제로 실행 → 로그인 전이라 `Error: Not logged in…` 원문이 ‘로그인 필요’로 표시되는 것까지 확인. 이 검증 환경에서는 OpenAI 로그인 서버가 막혀 있어 로그인·답변 수신은 못 함 | Codex CLI `codex exec` + “Sign in with ChatGPT” |
| **Gemini** | 🟡 **연동 구현 완료 · 답변 미확인** (키·결제 불필요, 내 PC 에서 설치·로그인 1번 필요) | Antigravity CLI 는 이 환경에서 설치 서버가 막혀 실행 못 함. 대신 구 Gemini CLI 로 ‘로그인 필요’ 오류 표시 경로만 확인 | Antigravity CLI `agy -p` + Google 계정(무료·AI Pro·Ultra) |
| **Muse (Meta)** | ⛔ **미지원 → 앱 열기만 가능** | 대시보드에서 호출하지 않음. ‘앱에서 열기’(meta.ai) 버튼만 제공. 루틴 담당으로 지정하면 실행하지 않고 ‘막힘(미지원)’으로 표시 | 소비자 계정 로그인으로 외부 앱이 모델을 부르는 공식 경로 없음 |

> 🟡 두 서비스는 내 PC 에서 로그인한 뒤 각 팀원의 **[연결 테스트]** 를 눌러 실제 답이 오면 그때 ‘연결됨’으로 바뀝니다. 그 전까지는 ‘확인 전’ 또는 ‘로그인 필요’로 남습니다.

### 서비스별 근거와 키·과금

**Claude**
- `claude -p`(헤드리스 모드)는 구독 로그인(`/login`)을 그대로 씁니다. Anthropic 지원 문서(2026-10-30 갱신): 구독으로 로그인한 경우 `claude -p` 사용량은 **구독 한도에서 차감**.
- `ANTHROPIC_API_KEY` 가 있으면 `-p` 는 **키를 우선 사용 → API 별도 과금**. 그래서 대시보드는 이 변수를 기본으로 CLI 에 넘기지 않습니다(`allowApiKeyEnv: false`).
- 대시보드는 `--tools ""`(파일 수정·명령 실행 도구 전부 끔), `--strict-mcp-config`, `--no-session-persistence` 로 실행해 대화만 합니다.

**GPT (ChatGPT)**
- Codex CLI 는 “Sign in with ChatGPT” 로그인으로 `codex exec` 를 비대화식으로 돌릴 수 있고, 저장된 로그인을 재사용합니다. 사용량은 ChatGPT 플랜의 Codex 한도에서 차감(별도 결제 없음).
- OpenAI 문서는 자동화에는 API 키를 권장한다고 적고 있지만, 로그인 방식도 공식 지원입니다. API 키(`CODEX_API_KEY`) 를 쓰면 **ChatGPT 구독과 별도로 과금**되므로 대시보드는 기본으로 키를 넘기지 않습니다.
- `--sandbox read-only` 로 쓰기를 막고 빈 작업 폴더(`data/work`)에서 실행합니다. 다만 Codex 는 코딩 에이전트라 읽기 전용 모드에서도 PC 의 파일을 **읽을 수는** 있습니다(도구를 완전히 끄는 공식 옵션은 찾지 못함).

**Gemini**
- **2026-06-18 부터 무료 개인 계정·Google AI Pro/Ultra 는 Gemini CLI 가 아니라 Antigravity CLI(`agy`)** 로 옮겨졌습니다(@google/gemini-cli 0.74.0 공식 README). 구 Gemini CLI 는 회사용 Code Assist 라이선스나 API 키 전용입니다.
- Antigravity CLI 공식 문서(검색 결과로 확인): `agy -p "<질문>"` 이 헤드리스 모드, 먼저 대화형으로 한 번 로그인해 둔 자격 증명을 씀. 이 환경에서는 antigravity.google 이 막혀 **문서 원문과 플래그를 직접 확인하지 못했습니다.** 플래그가 다르면 `ai-team.config.json` 의 `gemini.command` 로 바꿀 수 있습니다.
- 키 방식(선택): Google AI Studio 의 Gemini API 키는 결제 계정을 연결하지 않으면 무료 등급(엄격한 한도), 연결하면 **구독과 별도로 토큰당 과금**. AI Pro 구독은 API 키 한도를 올려 주지 않습니다. 쓰려면 `gemini` CLI + `GEMINI_API_KEY`(서버 PC 환경변수) + `gemini.allowApiKeyEnv: true`. 이번엔 키가 없어 **미검증**.

**Meta Muse**
- 소비자용 Meta AI 앱 로그인으로 외부 앱이 Muse 를 부르는 공식 CLI·OAuth 는 찾지 못했습니다 → **미지원**.
- 개발자용 **Meta Model API**(Muse Spark) 는 2026-07-09 공개 프리뷰로 열렸지만 **API 키 필요 + 미국 개발자 한정**(한국 가입 가능 여부는 공식 확인 못 함, 비공식 자료는 불가로 보도). 신규 크레딧 $20, 이후 토큰당 과금으로 보도됨. 이 환경에서 Meta 개발자 사이트가 막혀 **원문 확인 못 함** → 구현하지 않았습니다.

출처: [Claude Code 헤드리스](https://code.claude.com/docs/en/headless) · [Claude 플랜으로 Agent SDK·claude -p 사용](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) · [Claude Code 인증](https://code.claude.com/docs/en/authentication) · [Claude Code 설치](https://code.claude.com/docs/en/setup) · [Codex 비대화식 모드](https://developers.openai.com/codex/non-interactive-mode) · [ChatGPT 플랜으로 Codex 사용](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) · [Gemini CLI → Antigravity CLI 전환 공지](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/) · [Antigravity CLI 헤드리스](https://antigravity.google/docs/cli/headless/) · [Gemini API 요금제와 Google AI 플랜](https://ai.google.dev/gemini-api/docs/google-ai-plans) · [Meta: Muse Spark 1.1 / Model API](https://ai.meta.com/blog/introducing-muse-spark-meta-model-api/) · [Meta 개발자 블로그](https://dev.meta.ai/resources/blog/build-with-muse-spark)
(OpenAI·Google·Meta 문서 사이트는 이 검증 환경의 네트워크에서 막혀 있어, 해당 내용은 공식 CLI 패키지의 `--help`·README 와 공식 페이지 검색 결과로 확인했습니다.)

---

## 2. 내가 한 번만 하면 되는 설정 (Windows PC 기준)

1. **Node.js 20 이상** 설치 (nodejs.org 의 LTS).
2. **CLI 설치 + 로그인 각 1번** (PowerShell 에서)
   - Claude: `irm https://claude.ai/install.ps1 | iex` → `claude` 실행 → 브라우저에서 Pro/Max 계정으로 로그인 → `/exit`
   - GPT: `npm install -g @openai/codex` → `codex login` → “Sign in with ChatGPT”
   - Gemini: [Antigravity CLI 설치 안내](https://antigravity.google/docs/cli/install)의 Windows 설치 명령 → `agy` 실행 → Google 계정 로그인 → 종료
   - 확인: `claude auth status`, `codex login status`
3. 이 폴더에서 `npm start` (또는 `start-windows.cmd` 더블클릭) → 브라우저로 **http://localhost:8787**
4. 팀 채팅 왼쪽에서 GPT·Gemini·Claude 마다 **[연결 테스트]** 1번 → 실제 답이 오면 ‘연결됨’.
5. (선택) Chrome 주소창의 **앱 설치** 버튼 → 예전처럼 독립 창으로 사용. **[알림 켜기]** 로 답장 알림 허용.

### 갤럭시에서 쓰기 (같은 Wi-Fi)
1. PC 에서 `npm run lan` (또는 `start-windows.cmd --lan`). 창에 `같은 Wi-Fi: http://192.168.x.x:8787` 과 **접속 코드 8자리**가 나옵니다.
2. Windows 방화벽 창이 뜨면 **개인 네트워크만 허용**.
3. 갤럭시 Chrome/삼성 인터넷에서 그 주소 → 접속 코드 입력(기기당 1번). 이후 PC 와 같은 대화가 실시간으로 보입니다.
- 공유기 포트포워딩·외부 공개는 하지 마세요. 접속 코드를 바꾸려면 서버를 끄고 `data/secret.json` 을 지운 뒤 다시 켜면 됩니다(모든 기기 다시 입력).

---

## 3. 사용법

- **팀 채팅**: 받는 사람 `전체` 또는 한 명. 본문에 `@GPT` `@Gemini` `@Claude` `@Muse`(한글 `@클로드` 등도 됨)를 쓰면 그 팀원에게만 갑니다.
  - 보내기 전에 입력창 위에 **누구에게 가고 누가 빠지는지** 미리 보여 줍니다. ‘전체’는 미지원·미설치·로그인 필요 팀원을 빼고 보내고, 뺀 이유를 대화에 남깁니다.
  - 팀원마다 따로 실행하므로 **한 서비스가 실패해도 다른 답은 각자 도착**합니다. 실패한 답은 원문 오류와 **[다시 시도]** 버튼.
  - 각 팀원은 나와 그 팀원 사이의 최근 대화만 맥락으로 받습니다(같은 질문 비교 시 서로의 답에 영향받지 않게).
  - 답을 기다리는 동안에도 입력창은 막히지 않고, 쓰던 초안은 새로고침해도 남습니다.
- **루틴 업무**: 제목·담당·요청 내용·(선택) 매일 예약 시각. [지금 실행] 또는 예약 시각이 되면 담당에게 요청 → **결과는 승인 대기로만**. 오늘 완료 수는 왼쪽 ‘오늘 진행’ 막대에.
  - 예약은 **대시보드 서버가 켜져 있을 때만** 돕니다(PC 시계 기준). 그 시각에 꺼져 있었다면 그날 서버가 켜질 때 한 번 실행합니다.
- **승인 대기**: 채팅 답변의 [승인 대기로] 버튼이나 루틴 결과가 올라옵니다. [승인]/[반려]는 기록만 바꿉니다. 게시는 [복사] 후 직접.
- 기록은 `data/db.json` 에 저장돼 새로고침·서버 재시작 후에도 남습니다. 답을 기다리던 중 서버가 꺼지면 다음 시작 때 ‘중단됨’으로 표시합니다(가짜로 채우지 않음).

### 알림
- **PC(localhost)**: [알림 켜기] 후, 대시보드 창이 뒤에 있거나 다른 화면을 보고 있을 때 답장·승인 대기 도착을 Windows 알림으로 띄웁니다. **대시보드 창(또는 설치한 앱 창)이 열려 있어야** 합니다. 창을 닫아도 오는 푸시 알림은 아직 없습니다(다음 단계).
- **갤럭시(같은 Wi-Fi, http 주소)**: 브라우저가 http 주소의 알림을 막아서 **지금은 알림이 안 됩니다**(화면에 그렇게 표시). 휴대폰 알림이 필요하면 다음 단계로 HTTPS(예: Tailscale 같은 사설망의 HTTPS)를 붙여야 합니다.

---

## 4. 설정 파일 (선택)

`ai-team.config.example.json` 을 `ai-team.config.json` 으로 복사해 고칩니다. 없으면 기본값.
- `claude.model` / `gpt.model` / `gemini.model`: 모델 지정(비우면 각 CLI 기본값)
- `gemini.command`: `auto`(agy 우선, 없으면 gemini) / `agy` / `gemini` / 전체 경로
- `allowApiKeyEnv`: `true` 로 해야만 서버 PC 의 API 키 환경변수를 CLI 에 넘깁니다(**별도 과금될 수 있음**). 기본 `false`.
- `timeoutMs`: 한 답을 기다리는 최대 시간(기본 180초), `allowedHosts`: 접속 허용할 추가 호스트 이름

---

## 5. 검증 기록과 한계

- **단위 테스트** `npm test` — 15/15 통과. 가짜 CLI 로 응답 해석·로그인 오류 분류·시간 초과·API 키 차단·셸 특수문자 안전성·‘전체’ 제외 규칙·저장 유지·예약 실행·외부 사이트 요청 차단·접속 코드를 확인(실제 연동 검증은 아래 E2E 로).
- **브라우저 E2E** `npm run e2e` — 35/35 통과 (2026-12-16, Linux 클라우드 컨테이너의 Chromium).
  - PC: 1920×1080 창. 갤럭시: Playwright 의 **Galaxy S24 에뮬레이션**(360×780, DPR 3, Android Chrome UA)으로 같은 Wi-Fi 주소 + 접속 코드로 접속. **실기기 테스트가 아닙니다.**
  - Claude 는 실제 답변(“연결 확인”, “42”, “서울”, “확인”, 예약 루틴 “예약 실행 확인”)을 받았고, GPT·Gemini 는 실제 CLI 의 ‘로그인 안 됨’ 오류가 그대로 표시됐습니다.
  - 검증에 쓴 Claude 로그인은 이 클라우드 환경에 이미 로그인돼 있던 공식 `claude` CLI 였습니다(토큰을 꺼내거나 복사하지 않음). 내 PC 에서는 `claude` 로그인 1번이 필요합니다.
- **Windows 에서 직접 실행해 보지는 못했습니다.** Windows 용 처리(`.exe`/`.cmd` 찾기, 시간 초과 시 `taskkill`, `start-windows.cmd`)는 코드만 넣었습니다. 문제가 있으면 서버 창의 메시지를 알려 주세요.
- 구독 한도: 대시보드에서 보내는 질문·예약 루틴도 각 구독의 사용량에서 차감됩니다.

## 파일 구조
```
server.js            로컬 서버(HTTP·실시간 SSE·접속 보호)
lib/providers.js     서비스별 CLI 호출(claude / codex / agy·gemini), Muse 미지원
lib/team.js          연결 상태 규칙, 채팅 전달, 루틴·예약, 승인 대기
lib/run-cli.js       CLI 실행(stdin 전달, 시간 초과, API 키 변수 차단)
lib/store.js         data/db.json 저장(원자적 교체)
public/              화면(팀 채팅·루틴·승인), 서비스 워커(알림), 앱 설치 정보
test/                단위 테스트, 브라우저 E2E
data/                대화 기록·접속 코드 (저장소에 올리지 않음)
```
