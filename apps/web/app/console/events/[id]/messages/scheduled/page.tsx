import MessagingWorkspace from "../MessagingWorkspace";

// 옛 「문자 발송 대기 목록」 주소: 「예약」이 눌린 보낸 내역.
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
