import RewardsHome from "./RewardsHome";

export default async function ConsoleRewardsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><RewardsHome eventId={id} /></section>;
}
