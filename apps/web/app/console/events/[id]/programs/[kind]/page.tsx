import { notFound } from "next/navigation";
import { isProgramKind } from "../../../../console-navigation";
import { AttendeeScreenProvider } from "../../AttendeeScreenHub";
import PostsHome from "../../posts/PostsHome";
import ProgramsWorkspace from "../ProgramsWorkspace";

// 사진·게시글(photo · board)은 메뉴의 화면이다(owner 2026-12-28). 나머지 종류(럭키드로우 · 투표/설문 · 퀴즈 · Q&A · 만족도 평가)는
// 「이벤트 진행」이 대신하고, 옛 주소로만 열린다. 모르는 종류는 화면이 아니다.
export default async function ConsoleProgramKindPage({
  params,
}: {
  params: Promise<{ id: string; kind: string }>;
}) {
  const { id, kind } = await params;
  if (!isProgramKind(kind)) notFound();
  if (kind === "photo" || kind === "board") return <section className="console-page content-page"><PostsHome eventId={id} /></section>;
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        <ProgramsWorkspace eventId={id} kind={kind} />
      </AttendeeScreenProvider>
    </section>
  );
}
