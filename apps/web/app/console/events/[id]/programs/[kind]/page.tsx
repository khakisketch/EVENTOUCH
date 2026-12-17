import { notFound } from "next/navigation";
import { isProgramKind } from "../../../../console-navigation";
import { AttendeeScreenProvider } from "../../AttendeeScreenHub";
import ProgramsWorkspace from "../ProgramsWorkspace";

// 럭키드로우 · 투표/설문 · 퀴즈(주관식) · Q&A · 만족도 평가 · 포토 이벤트 · 행사 게시판 (v1.2): the participation program screen filtered to
// one kind. An unknown kind is not a screen.
export default async function ConsoleProgramKindPage({
  params,
}: {
  params: Promise<{ id: string; kind: string }>;
}) {
  const { id, kind } = await params;
  if (!isProgramKind(kind)) notFound();
  return (
    <section className="console-page programs-page">
      <AttendeeScreenProvider eventId={id} active="programs">
        <ProgramsWorkspace eventId={id} kind={kind} />
      </AttendeeScreenProvider>
    </section>
  );
}
