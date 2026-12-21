import { AttendeeScreenProvider } from "../../AttendeeScreenHub";
import NewEventWorkspace from "./NewEventWorkspace";

// 이벤트 만들기 (시안 13): 전용 페이지. 종류를 고르면 선택만 되고, 아래 고정 바의 「내용 작성」이 다음 단계로 이어 준다.
export default async function ConsoleNewEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        <NewEventWorkspace eventId={id} />
      </AttendeeScreenProvider>
    </section>
  );
}
