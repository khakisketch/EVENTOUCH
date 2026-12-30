// 공지 속 [이름]: 참가자 휴대폰에서 읽는 사람의 이름으로 바뀐다(owner 2026-12-30). 누가 읽는지 모르는 곳(티켓이 없는 휴대폰, TV)에서는 「참가자」다.
// 서식을 다 읽은 뒤의 글자에만 쓴다: 이름에 별표나 괄호가 들어 있어도 서식이나 링크가 되지 않는다.

/** 버튼으로 넣는 글자. 손으로 똑같이 적어도 된다. */
export const NAME_SLOT = "[이름]";
const NOBODY = "참가자";

export const withReaderName = (words: string, name = ""): string => words.replaceAll(NAME_SLOT, () => name.trim() || NOBODY);
