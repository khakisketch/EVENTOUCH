import { configuredPublicBase } from "../../../../../lib/public-origin";
import BoothHome from "./BoothHome";

export default async function ConsoleBoothsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page operations-page">
      <BoothHome eventId={id} publicBase={configuredPublicBase()} />
    </section>
  );
}
