import { AttendeeScreenProvider } from "../AttendeeScreenHub";
import ProgramsWorkspace from "./ProgramsWorkspace";

// 참여 프로그램 전체 (v1.2): every program kind in one list. The menu rows are the kind screens (`/programs/{kind}`); this address
// stays for the reminders and the overview, which link to a program or a review by id.
export default async function ConsoleProgramsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        <ProgramsWorkspace eventId={id} />
      </AttendeeScreenProvider>
    </section>
  );
}
