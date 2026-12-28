'use strict';

// Console-only P0 arrival safeguards (W23): a switched-in arrival card needs an explicit
// operator confirm on the embedded console only, arrival actions stay on the current reliable
// desk direction/readiness, late claim responses revalidate scope before printing, and print
// copy never promises hardware evidence. Synthetic source-level tests first, then real
// state-transition tests in web-console-arrival-transitions (no real print, send or production).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const arrivals = () => read("apps/web/app/staff/DeskArrivals.tsx");
const work = () => read("apps/web/app/staff/StaffEventWork.tsx");

test("a switched-in arrival card needs explicit operator confirmation on the embedded console", () => {
  // useCurrentArrival latches `replaced` and offers confirm(); no auto-settle timer may re-enable it.
  assert.match(arrivals(), /const confirm = useCallback\(\(\) => setPin\(\(current\) => \(\{[^{}]*replaced: false[^{}]*\}\)\), \[\]\);/u);
  assert.match(arrivals(), /return \{ arrival, replaced: pin\.replaced && arrival\?\.id === pin\.id, release, confirm \};/u);
  assert.doesNotMatch(arrivals(), /SETTLE_MS|setSettled|settling/u, "no timer may make a switched card actionable by itself");
  // Only the embedded console asks: /staff operators own the scan task and keep the fast next person.
  assert.match(work(), /const requireSwitchConfirm = Boolean\(embedded\);/u);
  assert.match(work(), /const switchedUnconfirmed = requireSwitchConfirm && arrivalCard\.replaced;/u);
  assert.match(work(), /replaced=\{switchedUnconfirmed\}/u, "the card's replaced prop follows the embedded-only gate");
  // The card shows a confirm action while unconfirmed, and all other actions stay hidden behind it.
  assert.match(arrivals(), /이 분이 맞으면 확인해 주세요/u);
  assert.match(arrivals(), /<ProductButton[^>]*onClick=\{onConfirm\}>이 분이 맞습니다<\/ProductButton>/u);
  assert.match(arrivals(), /\{replaced \? \(\s*<ProductButton[^>]*onClick=\{onConfirm\}>/u);
  // Working busy also holds the confirm button: it never fires while a request is in flight.
  assert.match(arrivals(), /disabled=\{working\} onClick=\{onConfirm\}/u);
});

test("keyboard Enter follows the same confirm gate as the buttons; F2/F3 keep working", () => {
  const source = arrivals();
  // Enter stays bound to the primary button only, and busy (which includes replaced) gates it.
  assert.match(source, /const busy = working \|\| replaced;/u);
  assert.match(source, /const enterHands = keys && !arrival\.review && !busy;/u);
  assert.match(source, /useDeskShortcuts\(enterHands, \{ Enter: onHand \}\)/u);
  assert.match(work(), /<DeskKeys enabled=\{deskKeys && arrivalActionable\(\) && !switchedUnconfirmed\} handlers=\{\{/u,
    "arrow/repeat keys stay off on an unconfirmed switched card");
  assert.match(work(), /enabled=\{deskKeys && arrivalActionable\(\) && !switchedUnconfirmed\} handlers=\{\{\s*\n?\s*F2:[^]*?F3: canSwitchDirection && !arrivalBusy \?/u,
    "F2/F3 direction and entry-mode switches stay mounted while the arrival move alone is gated");
});

test("arrival handover, approve and cancel share one desk-direction and freshness gate; print reports through the printer only", () => {
  const source = work();
  assert.match(source, /function arrivalActionable\(\): boolean \{[\s\S]*?return Boolean\(arrivalsOn && ready && selectedDesk && arrivalDesk\?\.id === deskId && assignment &&/u,
    "the gate names the reliable desk direction, readiness and the bound assignment");
  assert.match(source, /arrivals\.view && arrivals\.view\.desk\.id === deskId && !arrivals\.error &&/u,
    "the gate needs the current bound read, not an error with a stale view");
  assert.match(source, /arrivals\.view\.eventId === targetEventId && \(arrivals\.view\.assignmentId \?\? ""\) === arrivalAssignment &&/u,
    "the gate needs the read to belong to this event and assignment");
  assert.match(source, /selectedDesk\.action === arrivalDesk\.action && selectedDesk\.open !== false && arrivalDesk\.open !== false &&/u,
    "the gate needs the direction and open state to agree, from the selector and the read");
  assert.match(source, /directionMatchesView\(\) && !directionReview && !confirmingDirection &&/u,
    "an unconfirmed direction or a direction the read disagrees with blocks the actions");
  assert.match(source, /!pendingScanRef\.current && !pendingCorrectRef\.current && !correctUnknown && !scanUncertain &&/u,
    "a pending scan, correction or uncertain result blocks the actions");
  assert.match(source, /!refreshing && result\.kind === "idle" && !sessionExpired && !arrivals\.expired\);/u,
    "a list read in flight or an expired login blocks the actions");
  assert.match(source, /async function runArrival\(kind: "(handover|approve|readmit|cancel)"[\s\S]{0,200}?if \(arrivalBusy \|\| writeLocked \|\| switching \|\| !arrivalActionable\(\) \|\| switchedUnconfirmed\) return;/u,
    "runArrival names the kind and enforces the gate, the switch lock and the confirm");
  assert.doesNotMatch(source, /runArrival\("print"/u, "the print result is not a second runArrival call");
  assert.match(source, /busy=\{arrivalBusy \|\| writeLocked \|\| switching \|\| !arrivalActionable\(\)\}/u, "the card shows the gate as disabled");
  assert.match(source, /message=\{arrivalHoldReason\(\) \|\| arrivalMessage\}/u, "the card names the hold reason");
  assert.match(source, /도착 목록을 다시 확인하는 중입니다\. 잠시 뒤 다시 시도해 주세요\./u, "a read in flight gets its own hold reason");
  assert.match(source, /onPrint=\{\(\) => \{ if \(arrivalActionable\(\) && !switchedUnconfirmed\) setForcedPrint\(waiting\.id\); else setArrivalMessage\(arrivalHoldReason\(\)\); \}\}/u,
    "a forced print passes the same gate and explains the hold otherwise");
});

test("an approve without a following entry is a reported partial success, not a silent entry", () => {
  const source = work();
  assert.match(source, /if \(!\(await load\(true\)\) \|\| currentEventRef\.current !== targetEventId \|\| selectedDeskIdRef\.current !== deskId\) \{\s*\n?\s*return \{ ok: false as const, message: "승인은 됐지만 입장을 확인하지 못했습니다\. 도착 목록을 다시 확인한 뒤 입장 처리를 눌러 주세요\." \};/u);
  assert.match(source, /return handOver\(arrival\);\s*\n?\s*\}/u, "handover still follows a re-checked scope");
});

test("handover and cancel bind to the desk the last fresh read named", () => {
  const source = work();
  assert.match(source, /const atDesk = arrivalDesk\?\.id === deskId \? arrivalDesk : null;/u);
  assert.match(source, /if \(!atEntry \|\| arrivals\.view\?\.desk\.id !== deskId\) return \{ ok: false as const, message: "데스크 상태를 다시 확인한 뒤 진행해 주세요\." \};/u,
    "handover refuses a desk switch or refresh that happened meanwhile");
  assert.match(source, /if \(!arrivalsOn \|\| !atDesk \|\| arrivals\.view\?\.desk\.id !== deskId\) return \{ ok: false as const, message: "데스크 상태를 다시 확인한 뒤 진행해 주세요\." \};/u,
    "cancel refuses the same stale-desk case");
});

test("print jobs revalidate the latest scope on the late claim and report exactly once through the job", () => {
  const source = arrivals();
  assert.match(source, /eventId\?: string; assignmentId\?: string;/u, "the view carries the read identity for the claim check");
  assert.match(source, /export function ArrivalPrinter\(\{ eventId, assignmentId, deskId, action, open, enabled, station, arrival, fresh, view, forced, onForcedHandled, onDone \}/u,
    "the printer receives the bound desk, direction, open state, exact target and a fresh bit");
  assert.match(source, /if \(!view \|\| !view\.desk\.nametag \|\| view\.desk\.id !== deskId \|\| job \|\| busy\.current\) return;/u,
    "a read for another desk never starts a job");
  assert.match(source, /const wantedId = forced \|\| arrival;/u,
    "only the exact asked-for arrival prints, never a fallback next person");
  assert.match(source, /const wanted = view\.arrivals\.find\(\(item\) => item\.id === wantedId\);/u,
    "the claim binds to that exact target");
  assert.match(source, /const forcedTarget = forcedAtClaim && forced === wanted\.id;/u,
    "a reprint needs the explicit forced target, not any new read");
  assert.match(source, /if \(!forcedTarget && \(wanted\.printedAt \|\| wanted\.printFailedAt\)\) return;/u,
    "an automatic pass never re-enters a reported or failed tag");
  assert.match(source, /if \(wanted\.review \|\| stale\(wanted, now\) \|\| \(!forcedTarget && printed\.current\.has\(wanted\.id\)\)\) return;/u,
    "a review, stale or already-sent tag never prints");
  assert.match(source, /latestRef\.current = \{ eventId, assignmentId, deskId, enabled, fresh, view \};/u,
    "the late claim response checks the freshest render, not its own closure");
  assert.match(source, /const latestScope = latestRef\.current;/u,
    "the claim-time read identity is re-checked against the latest scope");
  assert.match(source, /latestScope\.deskId !== claim\.deskId \|\| !latestScope\.enabled \|\| !latestScope\.fresh\) \{ busy\.current = false; return; \}/u,
    "a late claim also re-checks the latest enabled read and the fresh bit");
  assert.match(source, /const settleRef = useRef/iu,
    "the settle callback keeps a stable identity across renders");
  assert.match(source, /void sendDeskCommand\(scope\.eventId, "arrival\.print-result", scope\.assignmentId, \{ deskId: scope\.deskId, arrivalId: job!\.id, station, ok \}\)/u,
    "exactly one report per job, naming the job's desk, never the latest render");
  assert.doesNotMatch(source, /reviewServer/u, "no second reviewServer report path exists");
  assert.match(source, /if \(!fresh\) \{ if \(forced\) onForcedHandled\(\); return; \}/u,
    "a pending effect drops both automatic and forced prints, consuming the forced request");
  assert.match(work(), /fresh=\{arrivalActionable\(\) && !refreshing && !writeLocked && !switching && !arrivalBusy\}/u,
    "a write lock, desk switch or in-flight arrival request also drops the print read");
  for (const banned of ["출력함", "인쇄로 보냈습니다"]) {
    assert.doesNotMatch(arrivals(), new RegExp(banned, "u"), `no hardware promise in DeskArrivals: ${banned}`);
  }
  assert.doesNotMatch(work(), /명찰을 인쇄로 보냈습니다/u, "no hardware promise in StaffEventWork");
  assert.match(arrivals(), /프린터로 보냄/u, "the screen says what it did, never that a paper came out");
  assert.match(arrivals(), /종이 명찰이 나왔는지 확인하세요|명찰을 프린터로 보냄/u);
  assert.match(work(), /인쇄 창에 출력을 보냈습니다\. 종이 명찰이 나왔는지 확인하세요\./u,
    "the scan print state names the dialog handoff and asks for a paper check");
});

test("only a completed target is released, and staff-only path behavior is untouched", () => {
  const source = work();
  assert.match(arrivals(), /const release = useCallback\(\(\s*finishedId\?: string\) => setPin\(\(current\) =>/u,
    "release takes the finished arrival id");
  assert.match(source, /if \(outcome\.ok\) arrivalCard\.release\(arrival\.id\);/u,
    "only the completed target releases; a meanwhile auto-switched card still needs confirming");
  assert.match(source, /export default function StaffEventWork\(\{ eventId, embedded \}: \{ eventId: string; embedded\?: EmbeddedDesk \}/u,
    "the embedded/staff split stays on one component");
  assert.match(source, /const arrivals = useDeskArrivals\(targetEventId, deskId, arrivalAssignment, arrivalsOn \|\| exitsOn\);/u,
    "the arrivals read wiring is unchanged");
  assert.match(source, /const canSwitchDirection = Boolean\(selectedDesk && !directionReview && \(embedded \|\| operatorViewer\)/u,
    "direction switching keeps its existing rule");
});

test("an explicit print press works with auto print off: the claim never clears a record it cannot reprint", () => {
  const work = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "apps/web/app/staff/StaffEventWork.tsx"), "utf8");
  assert.match(work, /enabled=\{!printPending && !nametagOpen && arrivalActionable\(\) && !switchedUnconfirmed\}/u);
  assert.match(work, /arrival=\{autoPrint && !\(embedded && phoneWidth\) \? \(waiting\?\.id \?\? ""\) : ""\}/u, "only auto print picks a person by itself, and never on a phone-width console embed (U7)");
});
