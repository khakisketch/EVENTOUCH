import SettingsWorkspace from "./SettingsWorkspace";

// 행사 설정: 탭 없는 한 화면(owner 2026-12-28). 모든 저장은 기존 명령 한 길로 가고, 검증은 서버가 한다.
export default async function ConsoleSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page settings-page">
      <SettingsWorkspace eventId={id} />
    </section>
  );
}
