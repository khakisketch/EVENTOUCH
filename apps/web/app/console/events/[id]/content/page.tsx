import AttendeeScreenHub, { AttendeeScreenProvider } from "../AttendeeScreenHub";
import ContentWorkspace from "./ContentWorkspace";

export default async function ConsoleContentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page content-page">
      <AttendeeScreenProvider eventId={id} active="content">
        <ContentWorkspace eventId={id} afterHeader={<AttendeeScreenHub eventId={id} active="content" />} />
      </AttendeeScreenProvider>
    </section>
  );
}
