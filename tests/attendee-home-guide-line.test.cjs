// 참가자 홈의 맨 위(소유자 2026-12-29 「상단 부분이 너무 복잡해」): 그림 한 장, 그 아래 행사 이름과 날짜뿐이다.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { renderComponent } = require("./helpers/render-web-component.cjs");

const load = (file) => import(pathToFileURL(path.join(__dirname, "..", "apps/web/lib", file)).href);
const event = { date: "2026-12-09", start: "09:00", end: "23:30" };
const sessions = [
  { id: "a", title: "오프닝", date: "2026-12-09", start: "14:10", end: "14:40", place: "그랜드홀" },
  { id: "b", title: "AI 에이전트", date: "2026-12-09", start: "14:50", end: "15:40", place: "그랜드홀" },
];
const picture = "/api/public/events/demo/files/banner";
const home = (props = {}) => {
  const { homeStyle, ...rest } = props;
  return renderComponent("../event/[slug]/home/AttendeeHomeLanding", {
    eventName: "겨울 개발자 컨퍼런스", hasTicket: true, keyvisual: picture, slug: "demo", onOpen() {}, event, sessions, clock: { date: "2026-12-09", time: "14:20" }, ...rest,
    homeStyle: { bannerKind: "image", heroTitle: "", heroSubtitle: "", heroLayout: "centered", ...homeStyle },
  });
};
const words = (document) => document.querySelector("[data-home-guide]");

test("the words stand under the picture and never on it: the event's name and its day", () => {
  const document = home();
  const banner = words(document).parentElement;
  assert.equal(banner.tagName, "SECTION");
  assert.equal(banner.firstElementChild.querySelector("img").getAttribute("src"), picture);
  assert.equal(banner.firstElementChild.textContent, "", "nothing is written over the picture");
  assert.equal(words(document).previousElementSibling, banner.firstElementChild);
  assert.deepEqual([...words(document).children].map((node) => [node.tagName, node.textContent]), [["H1", "겨울 개발자 컨퍼런스"], ["P", "12월 9일 수요일"]], "no D-day, no running session: those are on 행사 안내");
  assert.deepEqual([...words(home({ homeStyle: { heroTitle: "겨울 밤", heroSubtitle: "함께 만드는 하루" } })).children].map((node) => node.textContent), ["겨울 밤", "함께 만드는 하루", "12월 9일 수요일"], "the operator's own words stay");
});

test("a banner that is only a color has nothing to cover, so the words stand on it", () => {
  const document = home({ keyvisual: null, homeStyle: { bannerKind: "solid", bannerColor: "#101114", heroLayout: "image-only" } });
  assert.equal(document.querySelector("section img"), null);
  assert.match(words(document).parentElement.getAttribute("style"), /#101114/iu);
  assert.equal(words(document).querySelector("h1").textContent, "겨울 개발자 컨퍼런스", "a name can be hidden only where a picture already says it");
  assert.doesNotMatch(words(document).querySelector("h1").className, /visuallyHidden/u);
});

test("a name hidden because the picture already says it stays for a screen reader, and the day is still shown", () => {
  const hidden = words(home({ homeStyle: { heroLayout: "image-only", heroSubtitle: "숨긴 이름과 함께 숨는 문구" } }));
  assert.match(hidden.querySelector("h1").className, /visuallyHidden/u);
  assert.deepEqual([...hidden.children].map((node) => node.textContent), ["겨울 개발자 컨퍼런스", "12월 9일 수요일"]);
});

test("no day, or a day the operator hid, leaves no line at all", () => {
  for (const props of [{ event: { date: null, start: null, end: null } }, { showDay: false }]) assert.equal(words(home(props)).children.length, 1);
});

test("while the console still runs the event, the planned end does not end it on the phone", async () => {
  const { eventPhase } = await load("attendee-now.ts");
  const live = { ...event, end: "18:00", live: true };
  // The closing draw runs past 18:00: the running count and the ticket's 입장 상태 stay those of a running event.
  assert.equal(eventPhase({ date: "2026-12-09", time: "18:20" }, live, sessions), "during");
  assert.equal(eventPhase({ date: "2026-12-10", time: "00:10" }, live, sessions), null, "past midnight nothing is certain");
  // Not running in the console: the clock decides, and the operator's 종료 always wins.
  assert.equal(eventPhase({ date: "2026-12-08", time: "20:00" }, { ...live, live: false }, sessions), "before");
  assert.equal(eventPhase({ date: "2026-12-09", time: "18:20" }, { ...live, live: false }, sessions), "after");
  assert.equal(eventPhase({ date: "2026-12-09", time: "14:20" }, { ...live, ended: true }, sessions), "after");
});
