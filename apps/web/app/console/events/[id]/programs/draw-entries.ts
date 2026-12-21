// 응모 방식 간단 추첨의 응모 목록(운영자 읽기). 서버는 응모를 참가자 식별자와 함께 저장하고,
// 콘솔은 참가자 명단에서 이름만 찾아 화면에서는 가려서 보인다(식별자는 화면에 내보내지 않는다).

export type DrawEntry = { id: string; moduleId: string; name: string; at: string };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseDrawEntries(workspace: Record<string, unknown>): DrawEntry[] {
  const names = new Map<string, string>();
  if (Array.isArray(workspace.participants)) {
    for (const value of workspace.participants) {
      const person = record(value);
      if (person && typeof person.id === "string") names.set(person.id, str(person.name));
    }
  }
  if (!Array.isArray(workspace.drawEntries)) return [];
  return workspace.drawEntries.flatMap((value): DrawEntry[] => {
    const item = record(value);
    if (!item || typeof item.id !== "string" || typeof item.moduleId !== "string" || typeof item.participantId !== "string") return [];
    return [{ id: item.id, moduleId: item.moduleId, name: names.get(item.participantId) ?? "", at: str(item.at) }];
  });
}
