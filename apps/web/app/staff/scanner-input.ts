// A USB or Bluetooth barcode scanner types like a keyboard and ends with Enter (or Tab).
// This turns that burst back into the ticket text without any input field being focused.
// The typed character is used when it is plain ASCII (with Caps Lock undone). With a Korean
// input method on, the browser reports Hangul or "Process" instead, so the character is
// rebuilt from the physical key (US layout).

const SYMBOL_KEYS: Record<string, [string, string]> = {
  Digit0: ["0", ")"], Digit1: ["1", "!"], Digit2: ["2", "@"], Digit3: ["3", "#"], Digit4: ["4", "$"],
  Digit5: ["5", "%"], Digit6: ["6", "^"], Digit7: ["7", "&"], Digit8: ["8", "*"], Digit9: ["9", "("],
  Minus: ["-", "_"], Equal: ["=", "+"], Semicolon: [";", ":"], Quote: ["'", "\""], Comma: [",", "<"],
  Period: [".", ">"], Slash: ["/", "?"], Backslash: ["\\", "|"], BracketLeft: ["[", "{"], BracketRight: ["]", "}"],
};

export function scanCharacter(key: string, code: string, shift: boolean, capsLock = false): string {
  if (/^[\x21-\x7e]$/u.test(key)) {
    if (!capsLock || !/^[a-z]$/iu.test(key)) return key;
    return key === key.toLowerCase() ? key.toUpperCase() : key.toLowerCase();
  }
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return shift ? letter[1] : letter[1].toLowerCase();
  const pad = /^Numpad([0-9])$/.exec(code);
  if (pad) return pad[1];
  const symbol = SYMBOL_KEYS[code];
  return symbol ? symbol[shift ? 1 : 0] : "";
}

// Only ticket-shaped text is treated as a scan, so ordinary typing (a name, a reason)
// never submits anything.
export function looksLikeTicket(value: string): boolean {
  return /^(ET:|T-).{4,}|[?&]ticket=/i.test(value);
}

export type ScanKey = {
  key: string; code: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; timeStamp: number;
  /** 키를 누르고 있어 생기는 되풀이 입력. 스캐너 버스트나 접미사가 아니라서 무시한다. */
  repeat?: boolean;
  getModifierState?: (name: string) => boolean;
};

// 티켓 모양이 아닌데 4자 이상 한 번에 들어와 Enter·Tab으로 끝난 입력(스캐너 오독, 다른 바코드)은 `onNonTicket`으로 알린다.
// 화면은 그 Enter가 포커스된 버튼을 누르지 않게 막는다(데스크 한 명씩 처리 중 「다음 참가자」가 눌리면 안 된다).
export const NON_TICKET_BURST_MIN = 4;
// 스캐너는 키 사이가 수 ms다. 1~3자라도 이만큼 빠르게 들어와 Enter·Tab으로 끝나면 사람이 친 것이 아니라 오독 버스트로 본다.
export const FAST_KEY_GAP_MS = 40;
// 스캐너 접미사(CR+LF, Enter 두 번)는 앞 Enter·Tab 바로 뒤에 한 번 더 온다. 그 뒤 이 시간 안의 빈 Enter·Tab도 같은 버스트의 일부다.
export const SUFFIX_GAP_MS = 250;

// Returns the finished ticket when this key ends one, otherwise null. A pause longer than
// `gapMs` starts over: scanners send a whole code in one burst.
// 블루투스 스캐너·윈도 타임스탬프 흔들림으로 키 하나가 40ms를 넘어도 스캐너로 본다: 평균은 FAST_KEY_GAP_MS 이하, 가장 긴 간격은 이 값 이하.
export const SCAN_MAX_GAP_MS = 150;
// 사람이 치다 멈춘 글자가 버려진 뒤 이 시간 안에 시작된 버스트만 「앞에 사람 입력이 있었다」로 본다. 더 오래전 입력(이름을 치고 탭으로 행을 고른 경우 등)은 무관하다.
export const STALE_WINDOW_MS = 2000;

// Returns the finished ticket when this key ends one, otherwise null. A pause longer than
// `gapMs` starts over: scanners send a whole code in one burst.
// `meta`(선택)에는 티켓으로 끝난 버스트의 가장 긴 키 간격(`maxGap`)·평균 키 간격(`avgGap`)과, 그 바로 앞에 사람이 느리게 친 글자가 버려졌는지(`stale`)를 적는다.
// 코드 칸 스캔(fieldScanAction)이 스캐너 속도인지 판단하는 데 쓰며, 전역 스캔의 동작은 바꾸지 않는다. 반환된 함수의 `reset()`은 칸이 바뀔 때 남은 입력을 비운다.
export type ScanMeta = { maxGap: number; avgGap: number; stale: boolean };
export function createScanBuffer(gapMs = 500, onNonTicket?: (text: string) => void, meta?: ScanMeta) {
  let text = "";
  let staleAt = -Infinity;
  let burstStart = 0;
  let last = 0;
  let firstGapMax = 0;
  let lastTerminator = -Infinity;
  const read = (key: ScanKey): string | null => {
    if (key.repeat) return null;
    if (key.ctrlKey || key.metaKey || key.altKey) { text = ""; return null; }
    if (key.code === "ShiftLeft" || key.code === "ShiftRight" || key.code === "CapsLock") return null;
    if (text && key.timeStamp - last > gapMs) { text = ""; staleAt = last; }
    if (text) firstGapMax = Math.max(firstGapMax, key.timeStamp - last);
    last = key.timeStamp;
    if (key.code === "Enter" || key.code === "NumpadEnter" || key.code === "Tab") {
      const done = text;
      const fast = done.length > 0 && firstGapMax <= FAST_KEY_GAP_MS;
      const suffix = done === "" && key.timeStamp - lastTerminator <= SUFFIX_GAP_MS;
      if (meta) {
        meta.maxGap = firstGapMax;
        // 키 n개 사이의 n번 간격(마지막은 Enter까지)의 평균. 글자가 없으면 스캐너가 아니다.
        meta.avgGap = done.length > 0 ? (key.timeStamp - burstStart) / done.length : Infinity;
        meta.stale = staleAt > -Infinity && burstStart - staleAt <= STALE_WINDOW_MS;
      }
      staleAt = -Infinity;
      text = "";
      firstGapMax = 0;
      // 접미사 창은 내용이 있는 버스트(티켓·빠른 입력·4자 이상)가 끝날 때만 연다. 빈 Enter·Tab은 창을 늘리지 않아서
      // 사람이 빠르게 누른 Tab,Tab이나 Tab,Enter가 막히지 않는다.
      if (looksLikeTicket(done)) { lastTerminator = key.timeStamp; return done; }
      if (done.length >= NON_TICKET_BURST_MIN || fast) { lastTerminator = key.timeStamp; onNonTicket?.(done); return null; }
      if (suffix) onNonTicket?.(done);
      return null;
    }
    const character = scanCharacter(key.key, key.code, key.shiftKey, key.getModifierState?.("CapsLock") === true);
    if (!text) { firstGapMax = 0; burstStart = key.timeStamp; }
    text = character ? (text + character).slice(-2048) : "";
    return null;
  };
  return Object.assign(read, { reset() { text = ""; staleAt = -Infinity; firstGapMax = 0; } });
}

// 코드 칸(티켓 코드·경품 티켓·이름 검색)에 포커스가 있을 때의 스캔. 한글 입력기가 켜져 있으면 칸에는 「ㄸㅆ:…」처럼 한글이 쌓여 있어서(대문자도 사라진다)
// 물리 키로 되살린 코드와 칸의 값이 다르다. 티켓 모양에 칸 값과 다르다는 것이 이미 강한 증거라서 속도는 느슨하게 본다:
// 평균 키 간격 FAST_KEY_GAP_MS 이하이고 가장 긴 간격 SCAN_MAX_GAP_MS 이하일 때만 직접 처리한다(사람은 키당 100ms 이상).
// 티켓 칸은 그 바로 앞에 사람이 느리게 친 글자가 버려졌으면(`stale`: 치다 멈췄다 이어 친 부분 입력) 가로채지 않는다.
// 티켓 칸에서 칸의 값이 되살린 코드와 같으면(영문 상태) 칸의 평소 제출에 맡긴다. 이름 검색은 자유 입력이라 같아도 가로채 칸을 비우고(freeText), 티켓 모양의 빠른 버스트는 늘 스캔이라 stale을 보지 않는다.
export function fieldScanAction(scan: string | null, fieldValue: string, meta: ScanMeta, freeText = false): "none" | "native" | "intercept" {
  if (!scan) return "none";
  if (!freeText && fieldValue === scan) return "native";
  const fast = meta.avgGap <= FAST_KEY_GAP_MS && meta.maxGap <= SCAN_MAX_GAP_MS;
  return fast && (freeText || !meta.stale) ? "intercept" : "native";
}
