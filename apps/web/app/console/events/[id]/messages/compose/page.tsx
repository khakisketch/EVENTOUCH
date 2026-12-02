import ComposeWorkspace from "./ComposeWorkspace";

// Message compose (W14): the writing screen lives on its own route.
// 2-1 draws only the route foundation (header, read-only states, connection
// strip). The recipient, content and schedule sections arrive in 2-2..2-4,
// and the list keeps its own composer until the 2-5 cutover. No write path.
export default async function ConsoleMessageComposePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page messaging-page">
      <ComposeWorkspace key={id} eventId={id} />
    </section>
  );
}
