import MessagingWorkspace from "../MessagingWorkspace";

// 템플릿·자동 안내(2026-12-23): 자동 안내 줄과 저장한 템플릿 카드가 탭 없이 한 화면에 있다.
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
