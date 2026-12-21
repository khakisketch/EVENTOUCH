import { AttendeeScreenProvider } from "../AttendeeScreenHub";
import ProgramsWorkspace from "./ProgramsWorkspace";
import NewEventWorkspace from "./new/NewEventWorkspace";

// 참여 프로그램 전체 (v1.2): every program kind in one list. The menu rows are the kind screens (`/programs/{kind}`); this address
// stays for the reminders and the overview, which link to a program or a review by id.
// 이벤트 만들기 (시안 13): `?new=1`은 같은 주소의 전용 화면이다(왼쪽 메뉴가 「라이브 이벤트」에 그대로 머문다).
export default async function ConsoleProgramsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const creating = query.new !== undefined;
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        {creating ? <NewEventWorkspace eventId={id} /> : <ProgramsWorkspace eventId={id} />}
      </AttendeeScreenProvider>
    </section>
  );
}
