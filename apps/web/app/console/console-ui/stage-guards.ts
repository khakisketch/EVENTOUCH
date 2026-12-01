// The one place that says which known preconditions block the next stage move. 행사 설정 (which runs the move) and
// the overview/roster stage menu (which only points there) both read it, so the two never disagree. The server
// still re-checks every transition; this only avoids sending a predictable rejection.
export type StageGuard = "NO_ENTRY_DESK" | "ARCHIVE_DATA_UNAVAILABLE" | "ARCHIVE_OPEN_WORK";

export function stageTransitionGuard(input: {
  next: string | null;
  openEntryDeskCount: number;
  /** The archive preconditions could not be read (or a recheck is still required). Only used for ARCHIVED. */
  archiveDataUnavailable: boolean;
  registrationOpen: boolean;
  /** Participation modules with status OPEN. */
  openModules: number;
}): StageGuard | null {
  if (input.next === "LIVE" && input.openEntryDeskCount === 0) return "NO_ENTRY_DESK";
  if (input.next !== "ARCHIVED") return null;
  if (input.archiveDataUnavailable) return "ARCHIVE_DATA_UNAVAILABLE";
  if (input.registrationOpen || input.openModules > 0) return "ARCHIVE_OPEN_WORK";
  return null;
}
