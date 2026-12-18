// 채팅 기록·루틴·승인 대기·연결 상태를 JSON 파일 하나에 저장한다.
// 저장은 임시 파일에 쓴 뒤 이름을 바꿔서(원자적 교체) 중간에 꺼져도 파일이 깨지지 않게 한다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const EMPTY = () => ({ version: 1, messages: [], routines: [], approvals: [], providers: {} });
const MAX_MESSAGES = 3000;

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
}

export class Store {
  constructor(file) {
    this.file = file;
    this.timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = this.#load();
  }

  #load() {
    if (!fs.existsSync(this.file)) return EMPTY();
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { ...EMPTY(), ...d };
    } catch (err) {
      const backup = `${this.file}.broken-${Date.now()}`;
      fs.copyFileSync(this.file, backup);
      console.error(`[store] 저장 파일을 읽지 못해 새로 시작합니다. 원본 백업: ${backup} (${err.message})`);
      return EMPTY();
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.data.messages.length > MAX_MESSAGES) this.data.messages = this.data.messages.slice(-MAX_MESSAGES);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  // 서버가 답을 기다리던 중 꺼졌으면, 다시 켰을 때 "대기 중"으로 남겨 두지 않고 중단으로 표시한다.
  markInterrupted() {
    let n = 0;
    for (const m of this.data.messages) {
      if (m.status === 'pending' || m.status === 'queued') {
        m.status = 'error';
        m.errorKind = 'failed';
        m.error = '대시보드 서버가 다시 시작돼서 이 답변은 받지 못했어요. 다시 시도를 눌러 주세요.';
        n++;
      }
    }
    for (const r of this.data.routines) if (r.status === 'running') { r.status = 'blocked'; r.note = '서버 재시작으로 실행이 중단됐어요.'; n++; }
    if (n) this.flush();
    return n;
  }
}
