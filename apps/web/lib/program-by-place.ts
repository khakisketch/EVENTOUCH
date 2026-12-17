// Groups published programs by their place for the attendee 프로그램 page.
// Pure and framework-free so the grouping rules stay unit-testable.

export type PlaceProgramInput = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  place: string;
};

export type PlaceGroup<T extends PlaceProgramInput = PlaceProgramInput> = {
  /** The place as the operator typed it (trimmed, inner spaces collapsed); "" for the group without one. */
  place: string;
  /** True for the last, catch-all group of programs without a place. */
  unassigned: boolean;
  /** Program titles of this place in time order. */
  items: T[];
};

export const UNASSIGNED_PLACE_LABEL = "장소 미정";

function normalizePlace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function byTime(left: PlaceProgramInput, right: PlaceProgramInput): number {
  return left.date.localeCompare(right.date) || left.start.localeCompare(right.start)
    || left.end.localeCompare(right.end) || left.title.localeCompare(right.title, "ko");
}

/**
 * Places keep the order in which their earliest program starts; programs inside
 * a place are in time order; programs without a place form one final group.
 */
export function groupProgramsByPlace<T extends PlaceProgramInput>(programs: readonly T[]): PlaceGroup<T>[] {
  const sorted = programs.filter((item) => item.title.trim()).slice().sort(byTime);
  const groups = new Map<string, PlaceGroup<T>>();
  const none: T[] = [];
  for (const item of sorted) {
    const place = normalizePlace(item.place);
    if (!place) { none.push(item); continue; }
    const group = groups.get(place) ?? { place, unassigned: false, items: [] };
    group.items.push(item);
    groups.set(place, group);
  }
  const result = [...groups.values()];
  if (none.length) result.push({ place: "", unassigned: true, items: none });
  return result;
}
