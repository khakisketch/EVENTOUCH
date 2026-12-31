// 저장할 수 없는 글자: NUL과, 반쪽만 남은 이모지. PostgreSQL의 jsonb는 둘 다 거절해서, 그대로 두면 저장이 통째로 서버 오류가 된다.
const UNSTORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

// 칸 이름이 이러면 그 묶음을 글로 바꾸다가 서버 오류가 나거나, 베끼는 동안 다른 묶음의 뼈대가 바뀐다. 우리 화면은 보내지 않는다.
const NOT_A_FIELD = new Set(["__proto__", "toString", "valueOf"]);

function storable(value: unknown): unknown {
  if (typeof value === "string") return value.replace(UNSTORABLE, "");
  if (Array.isArray(value)) return value.map(storable);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (NOT_A_FIELD.has(key)) throw new SyntaxError("not a field name");
    return [key.replace(UNSTORABLE, ""), storable(item)];
  }));
}

/** 요청 본문을 읽는다. 다른 프로그램에서 붙여 넣은 글에 섞여 온 저장할 수 없는 글자는 빼고 받는다. */
export function parseBody(text: string): unknown {
  const value: unknown = JSON.parse(text || "{}");
  return /\\u|"(?:__proto__|toString|valueOf)"/.test(text) ? storable(value) : value;
}

/** 길이로 자른다. 끝에 걸린 이모지는 반쪽을 남기지 않고 뺀다. */
export function cut(text: string, max: number): string {
  const short = text.slice(0, max);
  return /[\ud800-\udbff]$/.test(short) ? short.slice(0, -1) : short;
}
