import LiveBoardWorkspace from "./LiveBoardWorkspace";

// 라이브 이벤트 현황 (owner 2026-12-22): 준비된 이벤트 카드 → 「어느 화면에 띄울까요?」 → 실행 → 같은 팝업에서 조작.
// 새 데이터는 없다. 화면과 추첨·퀴즈·투표는 기존 명령을 그대로 부른다.
export default async function ConsoleLiveBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page live-board-page">
      <LiveBoardWorkspace eventId={id} />
    </section>
  );
}
