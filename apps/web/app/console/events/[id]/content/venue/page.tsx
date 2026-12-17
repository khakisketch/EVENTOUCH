import { AttendeeScreenProvider } from "../../AttendeeScreenHub";
import ContentWorkspace from "../ContentWorkspace";

// 행사장 정보 (v1.2): the 장소 tab of the content screen, opened at its own address (the old `/content#content-venue`).
export default async function ConsoleContentVenuePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page content-page">
      <AttendeeScreenProvider eventId={id} active="content">
        <ContentWorkspace eventId={id} initialTab="venue" />
      </AttendeeScreenProvider>
    </section>
  );
}
