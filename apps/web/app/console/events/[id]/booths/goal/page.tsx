import GoalHome from "../GoalHome";

export default async function ConsoleBoothsGoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <GoalHome eventId={id} />
    </section>
  );
}
