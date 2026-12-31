import ParticipantList from "./ParticipantList";
import { configuredPublicBase } from "../../../../../lib/public-origin";

// Slice 6b of the frontend migration: operator participant management.
// Status changes go through participant.status under the operator session;
// the server re-checks role and membership, so the UI gate below is display
// only and never a permission decision.
export default async function ConsoleParticipantsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <section className="console-page participants-page">
      <ParticipantList eventId={id} publicBase={configuredPublicBase()} />
    </section>
  );
}
