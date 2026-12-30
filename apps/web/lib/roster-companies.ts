// 소속이 곧 그룹이다(소유자 2026-12-30). 명단을 소속으로 묶고, 소속 칸에 적은 글로 이미 있는 소속을 찾는다.

import { companyKey } from "./contact-normalize.cjs";
import { matchesAttendance, type AttendanceFilterPerson } from "./participant-attendance";

export type CompanyGroup<Person> = {
  /** 저장된 소속 그대로. 소속을 적지 않은 사람들은 빈 글자다. */
  key: string;
  name: string;
  people: Person[];
  /** 한 번이라도 들어온 사람. */
  came: number;
  /** 참가 확정됐는데 아직 안 온 사람(「미입장」 탭과 같은 기준). */
  notYet: number;
  /** 승인을 기다리는 사람. */
  waiting: number;
};

/** 소속은 가나다순, 소속을 적지 않은 사람들은 맨 뒤다. 수가 바뀌어도 줄이 자리를 옮기지 않는다. */
export function groupByCompany<Person extends AttendanceFilterPerson & { name: string; company: string }>(people: readonly Person[]): CompanyGroup<Person>[] {
  const groups = new Map<string, Person[]>();
  for (const person of people) {
    const key = person.company.trim();
    const mates = groups.get(key);
    if (mates) mates.push(person); else groups.set(key, [person]);
  }
  return [...groups].sort(([a], [b]) => a && b ? a.localeCompare(b, "ko") : a ? -1 : 1).map(([key, mates]) => ({
    key,
    name: key || "소속 없음",
    people: mates.sort((a, b) => a.name.localeCompare(b.name, "ko")),
    came: mates.filter((person) => matchesAttendance(person, "INSIDE") || matchesAttendance(person, "LEFT")).length,
    notYet: mates.filter((person) => person.status === "APPROVED" && matchesAttendance(person, "NOT_ENTERED")).length,
    waiting: mates.filter((person) => person.status === "PENDING").length,
  }));
}

// 한글은 한 글자가 여러 번에 나뉘어 적힌다(「마」 → 「말」 → 「마루」). 자모로 풀어 견주어 적는 동안 목록이 깜박이지 않게 한다.
const FIRST = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const MIDDLE = "ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ".split(" ");
const LAST = ["", ..."ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(" ")];
function letters(char: string): string {
  const at = char.charCodeAt(0) - 0xac00;
  return at < 0 || at > 11171 ? char : FIRST[Math.floor(at / 588)] + MIDDLE[Math.floor(at / 28) % 21] + LAST[at % 28];
}

/** 적은 글이 소속 이름의 어느 글자에서든 시작되면 찾은 것이다. 띄어쓰기와 「(주)」는 보지 않는다. */
export function companyMatches(company: string, typed: string): boolean {
  const wanted = [...companyKey(typed)].map(letters).join("");
  if (!wanted) return true;
  const chars = [...companyKey(company)].map(letters);
  const whole = chars.join("");
  let from = 0;
  for (const char of chars) {
    if (whole.startsWith(wanted, from)) return true;
    from += char.length;
  }
  return false;
}
