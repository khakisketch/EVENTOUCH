import { AttendeeScreenProvider } from "../../AttendeeScreenHub";
import ContentWorkspace from "../ContentWorkspace";

// 타임테이블 (v1.2): the 일정 tab of the content screen, opened at its own address (the old `/content#content-program`).
export default async function ConsoleContentProgramPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page content-page">
      <AttendeeScreenProvider eventId={id} active="content">
        <ContentWorkspace eventId={id} initialTab="program" />
      </AttendeeScreenProvider>
    </section>
  );
}
