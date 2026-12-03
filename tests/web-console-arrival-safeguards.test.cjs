'use strict';

// Console-only P0 arrival safeguards (W23): a switched-in arrival card needs an explicit
// operator confirm, arrival actions stay on the current reliable desk direction/readiness,
// pending scans/corrections and fresh-read gates block prints, and print copy never promises
// hardware evidence. Synthetic source-level tests only: no real print, send or production.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const arrivals = () => read("apps/web/app/staff/DeskArrivals.tsx");
const work = () => read("apps/web/app/staff/StaffEventWork.tsx");

test("a switched-in arrival card needs explicit operator confirmation, not a timer", () => {
  // useCurrentArrival latches `replaced` and offers confirm(); no auto-settle timer may re-enable it.
  assert.match(arrivals(), /const confirm = useCallback\(\(\) => setPin\(\(current\) => \(\{[^{}]*replaced: false[^{}]*\}\)\), \[\]\);/u);
  assert.match(arrivals(), /return \{ arrival, replaced: pin\.replaced && arrival\?\.id === pin\.id, release, confirm \};/u);
  assert.doesNotMatch(arrivals(), /SETTLE_MS|setSettled|settling/u, "no timer may make a switched card actionable by itself");
  // The card shows a confirm action while replaced, and all other actions stay hidden behind it.
  assert.match(arrivals(), /이 분이 맞으면 확인해 주세요/u);
  assert.match(arrivals(), /<ProductButton[^>]*onClick=\{onConfirm\}>이 분이 맞습니다<\/ProductButton>/u);
  assert.match(arrivals(), /\{replaced \? \(\s*<ProductButton[^>]*onClick=\{onConfirm\}>/u);
  // Working busy also holds the confirm button: it never fires while a request is in flight.
  assert.match(arrivals(), /disabled=\{working\} onClick=\{onConfirm\}/u);
});

test("keyboard Enter follows the same confirm gate as the buttons", () => {
  const source = arrivals();
  // Enter stays bound to the primary button only, and busy (which includes replaced) gates it.
  assert.match(source, /const busy = working \|\| replaced;/u);
  assert.match(source, /const enterHands = keys && !arrival\.review && !busy;/u);
  assert.match(source, /useDeskShortcuts\(enterHands, \{ Enter: onHand \}\)/u);
  assert.match(work(), /<DeskKeys enabled=\{deskKeys && arrivalActionable\(\) && !arrivalCard\.replaced\} handlers=\{\{/u,
    "arrow/repeat keys stay off on a switched card until it is confirmed");
});

test("arrival handover, approve, cancel and print share one desk-direction and freshness gate", () => {
  const source = work();
  assert.match(source, /function arrivalActionable\(\): boolean \{[\s\S]*?return Boolean\(arrivalsOn && ready && selectedDesk && arrivalDesk\?\.id === deskId && assignment &&/u,
    "the gate names the reliable desk direction, readiness and the bound assignment");
  assert.match(source, /\(!arrivals\.error \|\| Boolean\(arrivals\.view\)\) && !directionReview && !confirmingDirection &&/u,
    "an unconfirmed direction or a failed list read blocks the actions");
  assert.match(source, /!pendingScanRef\.current && !pendingCorrectRef\.current && !correctUnknown && !scanUncertain &&/u,
    "a pending scan, correction or uncertain result blocks the actions");
  assert.match(source, /result\.kind === "idle" && !sessionExpired && !arrivals\.expired\);/u,
    "an expired login blocks the actions");
  assert.match(source, /if \(arrivalBusy \|\| writeLocked \|\| !arrivalActionable\(\)\) return;/u, "runArrival enforces the gate");
  assert.match(source, /busy=\{arrivalBusy \|\| writeLocked \|\| !arrivalActionable\(\)\}/u, "the card shows the gate as disabled");
  assert.match(source, /message=\{arrivalHoldReason\(\) \|\| arrivalMessage\}/u, "the card names the hold reason");
  assert.match(source, /onPrint=\{\(\) => \{ if \(arrivalActionable\(\)\) setForcedPrint\(waiting\.id\); else setArrivalMessage\(arrivalHoldReason\(\)\); \}\}/u,
    "a forced print passes the same gate and explains the hold otherwise");
});

test("handover and cancel bind to the desk the last fresh read named", () => {
  const source = work();
  assert.match(source, /const atDesk = arrivalDesk\?\.id === deskId \? arrivalDesk : null;/u);
  assert.match(source, /if \(!atEntry \|\| arrivals\.view\?\.desk\.id !== deskId\) return \{ ok: false as const, message: "데스크 상태를 다시 확인한 뒤 진행해 주세요\." \};/u,
    "handover refuses a desk switch or refresh that happened meanwhile");
  assert.match(source, /if \(!arrivalsOn \|\| !atDesk \|\| arrivals\.view\?\.desk\.id !== deskId\) return \{ ok: false as const, message: "데스크 상태를 다시 확인한 뒤 진행해 주세요\." \};/u,
    "cancel refuses the same stale-desk case");
});

test("print jobs never auto-start after a desk or event change, and copy promises no hardware evidence", () => {
  const source = arrivals();
  assert.match(source, /deskId: string; fresh: boolean;/u, "the printer receives the bound desk id and a freshness bit");
  assert.match(source, /if \(!view \|\| !view\.desk\.nametag \|\| view\.desk\.id !== deskId \|\| job \|\| busy\.current\) return;/u,
    "a read for another desk never starts a job");
  assert.match(source, /if \(!fresh\) \{ if \(forced\) onForcedHandled\(\); return; \}/u,
    "a pending effect drops both automatic and forced prints, consuming the forced request");
  assert.match(source, /useEffect\(\(\) => \{\s*if \(job && \(!view \|\| view\.desk\.id !== deskId\)\) \{ setJob\(null\); printed\.current\.clear\(\); \}/u,
    "a desk or event switch drops a mounted print job instead of reporting it against the old desk");
  assert.match(source, /const wanted = forced \? view\.arrivals\.find\(\(item\) => item\.id === forced && !item\.review\)/u,
    "a forced print never prints a card that needs a decision");
  for (const banned of ["출력함", "인쇄로 보냈습니다"]) {
    assert.doesNotMatch(arrivals(), new RegExp(banned, "u"), `no hardware promise in DeskArrivals: ${banned}`);
  }
  assert.doesNotMatch(work(), /명찰을 인쇄로 보냈습니다/u, "no hardware promise in StaffEventWork");
  assert.match(arrivals(), /출력 보고됨/u, "a printed tag is reported as a report, not a physical fact");
  assert.match(arrivals(), /종이 명찰이 나왔는지 확인하세요|명찰 출력 보고됨/u);
  assert.match(work(), /인쇄 창에 출력을 보냈습니다\. 종이 명찰이 나왔는지 확인하세요\./u,
    "the scan print state names the dialog handoff and asks for a paper check");
});

test("staff-only path behavior is untouched", () => {
  const source = work();
  assert.match(source, /export default function StaffEventWork\(\{ eventId, embedded \}: \{ eventId: string; embedded\?: EmbeddedDesk \}/u,
    "the embedded/staff split stays on one component");
  assert.match(source, /const arrivals = useDeskArrivals\(targetEventId, deskId, arrivalAssignment, arrivalsOn \|\| exitsOn\);/u,
    "the arrivals read wiring is unchanged");
  assert.match(source, /const canSwitchDirection = Boolean\(selectedDesk && !directionReview && \(embedded \|\| operatorViewer\)/u,
    "direction switching keeps its existing rule");
});
