// 보낸 요청이 처리됐는지 모를 때 하는 말. 창은 이 말을 보고, 닫을 때 「저장되지 않습니다」라고 단정하지 않는다.

export const UNSURE = "응답을 확인하지 못했습니다. 같은 버튼을 다시 누르면 같은 요청을 다시 보냅니다.";
const UNCHECKED = "처리됐는지 확인하지 못했습니다.";
/** 다시 물었지만 조직·로그인·권한이 바뀌어 확인하지 못했다: 거절된 것처럼 들리지 않게 말한다. */
export const uncheckedWords = (message: string): string => (message === UNSURE ? UNSURE : `${UNCHECKED} ${message}`);
export const saysUnsure = (message: string): boolean => message === UNSURE || message.startsWith(UNCHECKED);
