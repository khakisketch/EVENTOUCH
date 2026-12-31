import DrawsWorkspace from "../DrawsWorkspace";

// 럭키드로우 › 럭키 번호 (2026-12-22): 한 화면에 한 기능. 옛 `/draws#draws-lucky`는 여기로 옮겨 온다.
export default async function ConsoleDrawsLuckyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page draws-page">
      <DrawsWorkspace eventId={id} focus="lucky" />
    </section>
  );
}
