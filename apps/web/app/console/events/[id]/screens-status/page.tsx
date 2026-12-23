import ScreensStatusWorkspace from "./ScreensStatusWorkspace";

// 실시간 화면 보기: 행사 대형 화면과 독립 스크린이 지금 보여 주는 장면을 한 곳에서 본다(읽기 전용).
export default async function ConsoleScreensStatusPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page" aria-label="실시간 화면 보기">
      <ScreensStatusWorkspace key={id} eventId={id} />
    </section>
  );
}
