// One definition of the desk screen's live numbers, read from the staff projection the screen already
// holds (refreshed after every scan). The header, the console line and the recent panel all use it, so two
// numbers for "inside" can never be on one screen.
export type CountedParticipant = { status: string; inside: boolean | null; everIn: boolean | null };

export function deskCounts(participants: readonly CountedParticipant[]): { inside: number; everIn: number; approved: number } {
  const approved = participants.filter((person) => person.status === "APPROVED");
  return {
    inside: approved.filter((person) => person.inside === true).length,
    everIn: approved.filter((person) => person.everIn === true).length,
    approved: approved.length,
  };
}
