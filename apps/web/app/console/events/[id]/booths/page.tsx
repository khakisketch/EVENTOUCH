import OperationsWorkspace from "../operations/OperationsWorkspace";

// 부스 이용 인증형 (v1.2; the booth half of 행사 운영, X3). It is the same workspace as the reception setup view, rendered for booths only, so
// the booth commands, receipts, conflicts and recovery stay in one place.
export default async function ConsoleBoothsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <OperationsWorkspace eventId={id} view="booths" modeHint="SELF" />
    </section>
  );
}
