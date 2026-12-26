import OperationsWorkspace from "../../operations/OperationsWorkspace";

// 부스 지도 (2026-12-25): its own menu row. The same workspace as the booth list, showing this part only, so the commands,
// receipts, conflicts and recovery stay in one place.
export default async function ConsoleBoothsMapPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <OperationsWorkspace eventId={id} view="booths" part="map" />
    </section>
  );
}
