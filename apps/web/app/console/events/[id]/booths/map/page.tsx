import BoothMap from "../BoothMap";

export default async function ConsoleBoothsMapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <BoothMap eventId={id} />
    </section>
  );
}
