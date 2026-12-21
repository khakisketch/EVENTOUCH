import LiveRunWorkspace from "./LiveRunWorkspace";

// 라이브 진행: 행사장 화면 연결을 한 번 고르고 「다음」 버튼 하나로 퀴즈·추첨·투표·공지를 순서대로 진행한다.
// 새 데이터는 workspace.liveRun(순서·진행 위치) 하나뿐이고, 화면과 추첨·퀴즈는 기존 명령을 그대로 부른다.
export default async function ConsoleLiveRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="console-page live-run-page">
      <LiveRunWorkspace eventId={id} />
    </section>
  );
}
