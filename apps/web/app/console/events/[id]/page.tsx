import EventHome from "./home/EventHome";

// 행사 홈. 단계 바꾸기와 공지 띄우기는 이 화면의 팝업에서 끝난다.
export default async function ConsoleEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page" aria-label="행사 운영 현황">
      <EventHome eventId={id} />
    </section>
  );
}
