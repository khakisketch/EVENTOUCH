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
export function createScanBuffer(gapMs = 500, onNonTicket?: (text: string) => void) {
  let text = "";
  let last = 0;
  let firstGapMax = 0;
  let lastTerminator = -Infinity;
  return (key: ScanKey): string | null => {
    if (key.repeat) return null;
    if (key.ctrlKey || key.metaKey || key.altKey) { text = ""; return null; }
    if (key.code === "ShiftLeft" || key.code === "ShiftRight" || key.code === "CapsLock") return null;
    if (text && key.timeStamp - last > gapMs) text = "";
    if (text) firstGapMax = Math.max(firstGapMax, key.timeStamp - last);
    last = key.timeStamp;
    if (key.code === "Enter" || key.code === "NumpadEnter" || key.code === "Tab") {
      const done = text;
      const fast = done.length > 0 && firstGapMax <= FAST_KEY_GAP_MS;
      const suffix = done === "" && key.timeStamp - lastTerminator <= SUFFIX_GAP_MS;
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
    if (!text) firstGapMax = 0;
    text = character ? (text + character).slice(-2048) : "";
    return null;
  };
}

// 티켓 코드 칸에 포커스가 있을 때의 스캔. 한글 입력기가 켜져 있으면 칸에는 「ㄸㅆ:…」처럼 한글이 쌓여 있어서(대문자도 사라진다)
// 물리 키로 되살린 코드와 칸의 값이 다르다. 같으면(영문 상태) 칸의 평소 제출에 맡기고, 다르면 되살린 코드를 직접 처리한다.
export function fieldScanAction(scan: string | null, fieldValue: string): "none" | "native" | "intercept" {
  if (!scan) return "none";
  return fieldValue === scan ? "native" : "intercept";
}
