// 현장 사진(시안 17)의 순수 모델: 구역마다 어떤 사진이 있는지, 올릴 수 있는 파일인지. 서버·화면을 부르지 않는다.

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Loose : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: number): string => value.toLocaleString("ko-KR");

/** 결과 보고서의 사진 슬라이드와 같은 여덟 구역(server/commands/event-evidence.js EVIDENCE_SECTIONS). */
export const SECTIONS = [
  { key: "SPACE", name: "공간 구성" },
  { key: "STAGE", name: "무대 연출" },
  { key: "PARTICIPANT_BOOTH", name: "참가자 부스" },
  { key: "ONSITE_DIRECTION", name: "현장 연출" },
  { key: "PRE_SETUP", name: "사전 세팅" },
  { key: "ARRIVAL_REGISTRATION", name: "도착·등록" },
  { key: "PROGRAM", name: "프로그램" },
  { key: "AWARDS", name: "시상식" },
] as const;
export type Section = (typeof SECTIONS)[number]["key"];
export const sectionName = (key: Section): string => SECTIONS.find((section) => section.key === key)?.name ?? "";

export type FieldPhoto = { id: string; section: Section; fileId: string; fileName: string; at: string };
export type FieldFacts = { stage: string; photos: FieldPhoto[] };

/** 서버가 둔 순서(나중에 올린 것이 먼저) 그대로 둔다: 보고서도 이 순서로 넣는다. */
export function fieldFactsOf(event: Loose, workspace: Loose): FieldFacts {
  const photos = (Array.isArray(workspace.evidencePhotos) ? workspace.evidencePhotos : []).flatMap((value): FieldPhoto[] => {
    const item = record(value);
    const image = record(item.image);
    const section = SECTIONS.find(({ key }) => key === item.section)?.key;
    return section && text(item.id) && text(image.fileId) ? [{ id: text(item.id), section, fileId: text(image.fileId), fileName: text(image.name) || "현장 사진", at: text(item.uploadedAt) }] : [];
  });
  return { stage: text(event.stage).toUpperCase(), photos };
}

export const photosIn = (facts: FieldFacts, section: Section): FieldPhoto[] => facts.photos.filter((photo) => photo.section === section);
/** 처음 여는 구역: 사진이 있는 첫 구역. */
export const firstSection = (facts: FieldFacts): Section => SECTIONS.find(({ key }) => photosIn(facts, key).length)?.key ?? SECTIONS[0].key;
/** 화면 제목 아래 한 줄. */
export function fieldWords(facts: FieldFacts): string {
  if (!facts.photos.length) return "아직 올린 사진이 없습니다. 구역마다 올리면 보고서의 그 구역 슬라이드에 들어갑니다.";
  return `${count(facts.photos.length)}장 · 구역 ${SECTIONS.length}곳 중 ${SECTIONS.filter(({ key }) => photosIn(facts, key).length).length}곳에 사진이 있습니다.`;
}
export const countWords = (value: number): string => (value ? `${count(value)}장` : "비어 있음");
/** 앞뒤 사진: 끝에서 넘기면 처음으로 돌아간다. */
export function beside(photos: readonly FieldPhoto[], id: string, step: 1 | -1): FieldPhoto | null {
  const at = photos.findIndex((photo) => photo.id === id);
  return at < 0 ? null : photos[(at + step + photos.length) % photos.length];
}

// ---- 올릴 파일 ----
/** 서버 한도(event-evidence.js EVIDENCE_MAX_BYTES). */
export const FILE_MAX = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
/** 파일 종류를 알려 주지 않는 브라우저에서는 이름으로 안다. */
export const photoType = (file: { type: string; name: string }): string => file.type || TYPES[file.name.split(".").pop()?.toLowerCase() ?? ""] || "";
/** 올릴 수 없는 까닭. 올릴 수 있으면 빈 글자. */
export function fileProblem(file: { type: string; name: string; size: number }): string {
  if (!Object.values(TYPES).includes(photoType(file))) return "JPG·PNG·WebP 사진만 올릴 수 있습니다";
  if (file.size > FILE_MAX) return `8MB까지 올릴 수 있습니다 (이 사진은 ${(file.size / 1024 / 1024).toFixed(1)}MB)`;
  return file.size ? "" : "빈 파일입니다";
}
/** 끝난 일 한 줄. stopped = 그만 올리기를 눌렀다. */
export function uploadedWords(section: Section, done: number, stopped = false): string {
  if (!done) return "";
  return stopped ? `「${sectionName(section)}」에 ${count(done)}장까지 올리고 멈췄습니다.` : `「${sectionName(section)}」에 사진 ${count(done)}장을 올렸습니다.`;
}
