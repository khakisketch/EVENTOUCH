// 데스크 한 명씩 처리 (현장 장비 기획서 H03, docs/design-decisions.md HD1~HD4). 노트북·콘솔의 데스크 모드 화면에서는
// 성공한 스캔 결과가 직원이 「다음 참가자」를 누를 때까지 남는다. 출입은 스캔 때 이미 확정됐고(IO-D02), 이 규칙은 화면 위의
// 한 명 처리 흐름만 정한다: 서버 잠금도 타이머도 없고, 스캔을 줄 세우지도 않는다.
//
// 순수 함수라 화면 없이 진리표로 검증한다. 결과 화면의 나머지 규칙(자동 넘김·카메라 띠)은 StaffEventWork가 그대로 가진다.

export type DeskHoldInput = {
  /** 데스크 설정의 화면 종류. 키오스크·태블릿은 지금 동작을 유지한다. */
  deskMode: string;
  /** 더 보기의 키오스크 전환(세션). */
  kiosk: boolean;
  activeTask: string;
  /** 휴대폰 카메라가 켜져 있으면 띠 방식(2026-11-29)을 유지한다. */
  cameraMounted: boolean;
  resultKind: string;
  action: string | undefined;
  /** 최근 처리에서 다시 연 이전 기록. */
  historicalScan: boolean;
  correctionChanged: boolean;
};

/** 이 결과가 「다음 참가자」 전까지 남아야 하는가. */
export function deskHoldActive(input: DeskHoldInput): boolean {
  return input.deskMode === "desk" && !input.kiosk && input.activeTask === "desk" && !input.cameraMounted
    && input.resultKind === "ok" && (input.action === "IN" || input.action === "OUT")
    && !input.historicalScan && !input.correctionChanged;
}

export type DeskHoldStepInput = {
  action: string | undefined;
  /** 데스크 설정의 명찰. 꺼짐(false)만 명찰 없음이다. */
  nametag: boolean | undefined;
  /** 이 결과의 명찰 출력을 이미 시도했다(자동 출력 전송, 이전에 출력, 인쇄 창을 연 적 있음). */
  printed: boolean;
  reentry: boolean;
};

/** 입장 + 명찰 + 재입장 아님 = 명찰을 먼저 다룬다. 그 밖(퇴장, 재입장, 명찰 없는 데스크)은 바로 「다음 참가자」다. */
export function deskNametagFlow(input: Pick<DeskHoldStepInput, "action" | "nametag" | "reentry">): boolean {
  return input.action === "IN" && input.nametag !== false && !input.reentry;
}

/** print = 「네임택 인쇄」가 주 동작, done = 「다음 참가자」가 주 동작. */
export function deskHoldStep(input: DeskHoldStepInput): "print" | "done" {
  return deskNametagFlow(input) && !input.printed ? "print" : "done";
}

// 인쇄 요청이나 인쇄 창 닫힘은 종이가 나왔다는 증거가 아니다(기획서 5.3): 문구는 직원이 확인하게 한다.
export const DESK_HOLD_REFUSED_NOTICE = "지금 참가자 처리가 끝나지 않아 방금 찍은 티켓은 처리하지 않았습니다. 「다음 참가자」를 누른 뒤 다시 찍어 주세요.";
export const DESK_HOLD_PRINT_NOTE = "「네임택 인쇄」로 명찰을 출력해 전달하세요. 명찰이 필요 없으면 「인쇄 없이 다음」을 누르세요.";
export const DESK_HOLD_TAG_DONE_NOTE = "명찰이 나왔는지 확인하고 전달한 뒤 「다음 참가자」를 누르세요.";
export const DESK_HOLD_DONE_NOTE = "처리가 끝났습니다. 「다음 참가자」를 누른 뒤 다음 티켓을 찍어 주세요.";

/** 결과 아래 한 줄 안내. */
export function deskHoldNote(input: DeskHoldStepInput): string {
  if (deskHoldStep(input) === "print") return DESK_HOLD_PRINT_NOTE;
  // 명찰 흐름이 이 결과에 해당할 때만 명찰 확인 문구다. 퇴장·재입장은 앞서 뽑은 기록(printed)이 있어도 명찰을 말하지 않는다.
  return deskNametagFlow(input) ? DESK_HOLD_TAG_DONE_NOTE : DESK_HOLD_DONE_NOTE;
}
