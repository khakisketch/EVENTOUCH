import ParticipantList from "../ParticipantList";
import { configuredPublicBase } from "../../../../../../lib/public-origin";

// 참가자 등록(현장 등록) (v1.2): the roster with its 「참가자 추가」 form opened. No new screen and no new command: the form is
// the roster's own, so permission, stage and receipt checks stay where they are.
export default async function ConsoleParticipantRegisterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page participants-page">
      <ParticipantList eventId={id} publicBase={configuredPublicBase()} register />
    </section>
  );
}
