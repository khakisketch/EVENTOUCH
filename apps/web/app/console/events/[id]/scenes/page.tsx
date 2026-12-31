import ScenesWorkspace from "./ScenesWorkspace";

// 전광판 장면 (owner 2026-12-22): 「라이브 이벤트」 묶음의 탭. 장면을 만들고 고치는 곳이고, 띄우기는 라이브 이벤트 현황에서 한다.
export default async function ConsoleScenesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page scenes-page">
      <ScenesWorkspace eventId={id} />
    </section>
  );
}
