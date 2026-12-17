import DrawsWorkspace from "../DrawsWorkspace";

// 투표/설문 › 순위 투표 (v1.2): the draw stage opened on its ranked vote (the old `/draws#draws-vote`).
export default async function ConsoleDrawsVotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page draws-page">
      <DrawsWorkspace eventId={id} focus="vote" />
    </section>
  );
}
