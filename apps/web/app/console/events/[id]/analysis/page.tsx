import StatsHome from "./StatsHome";

export default async function ConsoleStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><StatsHome eventId={id} /></section>;
}
