import MessagingWorkspace from "../MessagingWorkspace";

// 안내 문자 관리 (v1.2): the template library and the automatic notices of the message screen, as its two tabs.
export default async function ConsoleMessageTemplatesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page messaging-page">
      <MessagingWorkspace eventId={id} view="templates" />
    </section>
  );
}
