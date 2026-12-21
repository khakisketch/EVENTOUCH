import DrawsWorkspace from "./DrawsWorkspace";

// 럭키드로우 › 경품 추첨 (2026-12-22). 모바일 룰렛과 럭키 번호는 `roulette`·`lucky`, 팀 투표는 `vote`가 따로 맡는다.
export default async function ConsoleDrawsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page draws-page">
      <DrawsWorkspace eventId={id} focus="draw" />
    </section>
  );
}
