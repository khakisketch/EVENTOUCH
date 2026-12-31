import { AttendeeScreenProvider } from "../AttendeeScreenHub";
import ProgramsWorkspace from "./ProgramsWorkspace";
import NewEventWorkspace from "./new/NewEventWorkspace";
import { isProgramKind } from "../../../console-navigation";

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
  // 종류 화면의 「다른 방식」: 그 종류의 만들기 방식만 보인다(예: 럭키드로우 → 룰렛·럭키번호·간단 추첨·무대 럭키드로우).
  const kind = typeof query.kind === "string" && isProgramKind(query.kind) ? query.kind : undefined;
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        {creating ? <NewEventWorkspace eventId={id} kind={kind} /> : <ProgramsWorkspace eventId={id} />}
      </AttendeeScreenProvider>
    </section>
  );
}
