import { useEffect, useRef } from "react";
import { createScanBuffer, fieldScanAction, type ScanMeta } from "../../../../staff/scanner-input";

/**
 * USB·블루투스 QR 스캐너는 글자를 빠르게 치고 Enter를 누르는 키보드다. 화면 어디에 있든 티켓 모양의 글자가 한 번에 들어오면 찍은 것으로 본다.
 * 찾기 칸에 있을 때 찍어도 된다: 사람이 천천히 적은 글자는 건드리지 않는다(규칙은 staff/scanner-input.ts, 입장·퇴장 화면과 같다).
 */
export function useTicketScanner(enabled: boolean, onTicket: (code: string) => void) {
  const handler = useRef(onTicket);
  handler.current = onTicket;
  useEffect(() => {
    if (!enabled) return;
    const meta: ScanMeta = { maxGap: Infinity, avgGap: Infinity, stale: false };
    // 다른 바코드를 잘못 찍어도 끝의 Enter가 초점이 있는 버튼을 누르지 않게 한다.
    let misread = false;
    const read = createScanBuffer(500, () => { misread = true; }, meta);
    const onKey = (event: KeyboardEvent) => {
      misread = false;
      const code = read(event);
      const field = event.target instanceof HTMLInputElement ? event.target : null;
      if (misread && !field && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
      if (!code) return;
      if (field && fieldScanAction(code, field.value, meta, true) !== "intercept") return;
      event.preventDefault();
      event.stopPropagation();
      // 한글 입력기가 조합하던 글자를 칸에 먼저 내려놓게 한다: 부르는 쪽이 그 뒤에 칸을 비운다.
      field?.blur();
      window.setTimeout(() => handler.current(code), 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled]);
}
