import NoticesWorkspace from "../notices/NoticesWorkspace";

// 공지사항: 메뉴에는 없고 행사 설정의 「공지 보기」로 들어온다(owner 2026-12-28).
export default async function ConsoleNoticesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page content-page">
      <NoticesWorkspace eventId={id} />
    </section>
  );
}
