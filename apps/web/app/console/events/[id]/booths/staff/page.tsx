import OperationsWorkspace from "../../operations/OperationsWorkspace";

// 스탭 인증형 (v1.2): the booth screen for the staff-confirmed stamp mode. It is the same workspace as 부스 이용 인증형, so the booth commands,
// receipts, conflicts and recovery stay in one place; the stamp tour runs one mode at a time, and a screen opened while the other mode is
// running says so and offers the mode switch (with its review step) that the screen already has.
export default async function ConsoleBoothsStaffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <OperationsWorkspace eventId={id} view="booths" modeHint="STAFF" />
    </section>
  );
}
