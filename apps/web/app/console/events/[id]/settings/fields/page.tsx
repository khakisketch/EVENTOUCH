import FieldsRedirect from "./FieldsRedirect";

// 옛 신청 항목 주소: 행사 페이지 › 신청 양식(/form)으로 query와 hash를 지켜 넘긴다.
export default async function ApplicationFieldsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><FieldsRedirect eventId={id} /></section>;
}
