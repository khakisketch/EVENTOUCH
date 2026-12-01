import FieldsWorkspace from "../settings/fields/FieldsWorkspace";

// 행사 페이지 › 신청 양식 (V3.3): 신청 항목·순서·필수 여부와 동의 문구. 편집기는 예전 신청 항목 화면의 것이고
// 쓰기 권한은 participants 그대로다. 옛 /settings/fields 주소는 이 화면으로 넘어온다.
export default async function EventFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><FieldsWorkspace eventId={id} /></section>;
}
