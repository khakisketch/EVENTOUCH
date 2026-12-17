import SlidesView from "./SlidesView";

// Full-screen slide deck of one report (preview tab and "PDF로 저장" print view).
export default async function ReportSlidesPage({
  params,
}: {
  params: Promise<{ id: string; reportId: string }>;
}) {
  const { id, reportId } = await params;
  return <SlidesView eventId={id} reportId={reportId} />;
}
