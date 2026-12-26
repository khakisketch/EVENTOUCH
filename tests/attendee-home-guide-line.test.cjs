// 참가자 홈 키비주얼 아래 줄 (2026-12-10): 행사 전 D-day, 당일 지금 세션, 끝나면 감사 인사.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "..", "apps/web/lib/attendee-now.ts")).href);
const event = { date: "2026-12-09", start: "09:00", end: "23:30" };
const sessions = [
  { id: "a", title: "오프닝", date: "2026-12-09", start: "14:10", end: "14:40", place: "그랜드홀" },
  { id: "b", title: "AI 에이전트", date: "2026-12-09", start: "14:50", end: "15:40", place: "그랜드홀" },
];
const venue = "모아 컨벤션홀";

test("the home line follows the clock in one bold word and at most one short fact", async () => {
  const { homeGuideLine } = await load();
  const at = (date, time) => homeGuideLine({ date, time }, event, sessions, venue);
  assert.deepEqual(at("2026-12-06", "10:00"), { lead: "D-3", text: "12월 9일 (수)", tone: "plain" });
  assert.deepEqual(at("2026-12-08", "20:00"), { lead: "내일", text: "09:00 시작", tone: "plain" });
  assert.deepEqual(at("2026-12-09", "08:30"), { lead: "오늘", text: "09:00 시작", tone: "now" });
  assert.deepEqual(at("2026-12-09", "14:20"), { lead: "지금", text: "오프닝", tone: "now" });
  assert.deepEqual(at("2026-12-09", "14:44"), { lead: "14:50", text: "AI 에이전트", tone: "now" });
  assert.deepEqual(at("2026-12-09", "20:00"), { lead: "오늘", text: "행사 진행 중", tone: "now" });
  assert.deepEqual(at("2026-12-10", "12:00"), { lead: "행사 종료", text: "", tone: "done" });
});

test("once the operator ends the event the line says so, whatever the clock says", async () => {
  const { homeGuideLine } = await load();
  for (const [date, time] of [["2026-12-06", "10:00"], ["2026-12-09", "14:20"], ["2026-12-09", "20:00"], ["2026-12-10", "12:00"]]) {
    assert.deepEqual(homeGuideLine({ date, time }, { ...event, ended: true }, sessions, venue), { lead: "행사 종료", text: "", tone: "done" }, `${date} ${time}`);
  }
});

test("while the console still runs the event, the planned end does not end it on the phone", async () => {
  const { eventPhase, homeGuideLine } = await load();
  const live = { ...event, end: "18:00", live: true };
  // The closing draw runs past 18:00: the line, the running count and the ticket's 입장 상태 stay those of a running event.
  assert.equal(eventPhase({ date: "2026-12-09", time: "18:20" }, live, sessions), "during");
  assert.deepEqual(homeGuideLine({ date: "2026-12-09", time: "18:20" }, live, sessions, venue), { lead: "오늘", text: "행사 진행 중", tone: "now" });
  // Past midnight, or an event nobody ended: neither 「행사 종료」 nor 「오늘 … 진행 중」 is certain.
  assert.equal(eventPhase({ date: "2026-12-10", time: "00:10" }, live, sessions), null);
  assert.deepEqual(homeGuideLine({ date: "2026-12-10", time: "00:10" }, live, sessions, venue), { lead: null, text: "12월 9일 (수) · 모아 컨벤션홀", tone: "plain" });
  // Not running in the console: the clock decides as before, and the operator's 종료 always wins.
  assert.equal(eventPhase({ date: "2026-12-09", time: "18:20" }, { ...live, live: false }, sessions), "after");
  assert.equal(eventPhase({ date: "2026-12-09", time: "14:20" }, { ...live, ended: true }, sessions), "after");
});

test("without a clock (console preview) or a date the plain date · place line stays", async () => {
  const { homeGuideLine } = await load();
  assert.deepEqual(homeGuideLine(null, event, sessions, venue), { lead: null, text: "12월 9일 (수) · 모아 컨벤션홀", tone: "plain" });
  assert.equal(homeGuideLine({ date: "2026-12-09", time: "10:00" }, { date: null, start: null, end: null }, [], "").text, "일정 · 장소");
});
