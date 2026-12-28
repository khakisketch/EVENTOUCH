import TemplatesHome from "./TemplatesHome";

export default async function ConsoleMessageTemplatesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page">
      <TemplatesHome eventId={id} />
    </section>
  );
}
