import MessagingWorkspace from "../MessagingWorkspace";

// 문자 발송 대기 목록 (v1.2): the send list opened on its 발송 예정 bucket.
export default async function ConsoleMessageScheduledPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page messaging-page">
      <MessagingWorkspace eventId={id} view="scheduled" />
    </section>
  );
}
