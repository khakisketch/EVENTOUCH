'use strict';

// Locks the approved engage screen (DESIGN.md "참여하기 확정 구성", mockup
// engage-options.html, option B "행사 색 위의 탭과 카드"): kind tabs over
// white program cards on the event's own color; the write contracts do not
// change.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../apps/web/app/event/[slug]/engage');
const client = fs.readFileSync(path.join(dir, 'EngageClient.tsx'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'engage.module.css'), 'utf8');

test('the page keeps the event accent but uses the white interior ground', () => {
  assert.match(client, /normalizeHomeStyle\(.*homeStyle\)\.backgroundColor/su);
  // Reopened 2026-11-20: the ground and its ink come from AttendeeSurface (a1 white, a2 the event's own color).
  assert.match(client, /color=\{state.kind === "ready" \? state.theme.accent \?\? undefined : undefined\}/u);
  assert.doesNotMatch(client, /attendeeLook\(|<EventBanner/u);
  assert.match(css, /--engage-ground:\s*var\(--ev-ground, var\(--paper\)\)/u);
  assert.match(css, /--engage-ink:\s*var\(--ev-ground-ink, var\(--ink\)\)/u);
  assert.match(css, /\.page\s*\{[^}]*background:\s*var\(--engage-ground\)/su);
});

test('kinds are tabs, shown only for kinds the event has and only with more than one', () => {
  assert.match(client, /const typeOrder = \[\.\.\.new Set\(state\.modules\.map\(\(module\) => module\.type\)\)\]/u);
  assert.match(client, /typeOrder\.length > 1 \? \(/u);
  assert.match(client, /aria-label="참여 종류"/u);
  assert.match(client, /aria-pressed=\{type === currentType\}/u);
  assert.match(client, /requestedType \?\? \(state\.quizLive && typeOrder\.includes\("quiz"\) \? "quiz" : typeOrder\[0\]\)/u, 'a ?program= link opens its own kind');
  // Reopened 2026-11-20: programs to do lead; finished ones (a submitted poll, quiz or survey, or a closed program) fold into one list.
  assert.match(client, /activeModules\.map\(\(module, index\) => liveCurrent\(module\) \? renderModule\(module, index, false\) : renderRow\(module\)\)/u);
  assert.match(client, /doneModules\.map\(\(module, index\) => liveCurrent\(module\) \? renderModule\(module, index, true\) : renderRow\(module\)\)/u);
  assert.match(client, /완료한 참여 \{doneModules\.length\}개/u);
  assert.match(client, /open=\{!folded && index === 0\}/u, 'the list opens its first card; a ?program= link shows that program alone (focused), never folded');
});

test('an unfinished poll, quiz or survey is a dot on its tab, not a count', () => {
  assert.match(client, /\["poll", "quiz", "survey"\]\.includes\(module\.type\) && module\.status !== "CLOSED" && !state\.submittedModuleIds\.includes\(module\.id\)/u);
  assert.match(css, /\.todoDot\s*\{[^}]*var\(--brand\)/su);
});

test('the participation hub returns to itself without changing direct program links or home access', () => {
  const home = fs.readFileSync(path.join(dir, '../home/HomeShell.tsx'), 'utf8');
  // Reopened 2026-12-08 (Y7): the hub lists each program by its own title and opens it as its own work screen (?program=&from=play);
  // the old "퀴즈·설문·Q&A" row that opened a second list at /engage?from=play is gone.
  assert.match(home, /href=\{`\$\{base\}\/engage\?program=\$\{encodeURIComponent\(program\.id\)\}&from=play`\}/u);
  assert.doesNotMatch(home, /퀴즈·설문·Q&A/u);
  assert.match(client, /setFromPlay\(params\.get\("from"\) === "play"\)/u);
  assert.match(client, /const hubHref = `\/event\/\$\{encodeURIComponent\(slug\)\}\/home\?view=play`;/u);
  assert.match(client, /const backHref = fromPlay \? hubHref : fromProgram \? programHref : `\/event\/\$\{encodeURIComponent\(slug\)\}\/home`;/u, 'a direct link keeps the home as its way back; a hub link returns to the hub (W75), a 프로그램 row to the 프로그램 screen');
  assert.match(client, /<AttendeeTopBar title="참여하기" href=\{backHref\} backLabel=\{backLabel\} \/>/u);
  assert.match(client, /const value = params\.get\("program"\) \?\? ""/u);
});

test('2026-12-25: an event opened from the 프로그램 screen goes back to it, a quiz question to its quiz first', () => {
  assert.match(client, /setFromProgram\(params\.get\("from"\) === "program"\)/u);
  assert.match(client, /const programHref = `\/event\/\$\{encodeURIComponent\(slug\)\}\/program`;/u);
  assert.match(client, /const listHref = fromProgram\s*\? listType \? `\/event\/\$\{encodeURIComponent\(slug\)\}\/engage\?type=\$\{listType\}&from=program` : programHref/u);
  assert.match(client, /fromProgram \? `&type=\$\{encodeURIComponent\(module\.type\)\}&from=program` : ""/u, 'a row of the list keeps the way back');
  assert.match(client, /const listLabel = fromProgram && !listType \? "프로그램으로 돌아가기" : `\$\{listName\} 목록으로 돌아가기`;/u);
  const home = fs.readFileSync(path.join(dir, '../home/HomeShell.tsx'), 'utf8');
  assert.match(home, /const toProgram = gameOpen && openedFrom !== "play" && new URLSearchParams\(window\.location\.search\)\.get\("from"\) === "program";/u);
  assert.match(home, /if \(toProgram\) \{\s*router\.push\(`\/event\/\$\{encodeURIComponent\(slug\)\}\/program`\);\s*return;/u, 'the lucky number, roulette, team vote and stamps too');
  const spotlight = fs.readFileSync(path.join(dir, '../AttendeeSpotlight.tsx'), 'utf8');
  assert.equal((spotlight.match(/&\$\{FROM_PROGRAM\}/gu) ?? []).length, 5, 'the live banner opens the same screens with the same way back');
});

test('program state is a chip and choices are hairline rows with the radio on the text line', () => {
  assert.match(client, /data-state=\{hasPending/u);
  for (const state of ['todo', 'done', 'check', 'end']) assert.match(css, new RegExp(`span\\[data-state="${state}"\\]`));
  assert.match(css, /\.moduleCard \.choiceRow\s*\{[^}]*display:\s*flex/su, 'beats the card label rule that stacked the radio above its text');
  assert.match(css, /\.scoreChoice:has\(input:checked\)\s*\{[^}]*background:\s*var\(--ink\)/su);
});

test('a voted poll shows its public counts as bars', () => {
  assert.match(client, /aria-label="투표 결과"/u);
  assert.match(client, /data-mine=\{props\.pollChoice === option \|\| undefined\}/u);
  assert.match(css, /\.resultRow i\s*\{[^}]*var\(--info-soft\)/su);
});

test('submit, recovery and conflict contracts are unchanged', () => {
  for (const text of ['response.submit', 'question.submit', 'expectedContentVersion', '참여 내용이 변경됐습니다', '서버 처리 결과 확인', '요청 결과 확인', '제출을 마쳤습니다. 참여해 주셔서 감사합니다.', '참가 확정 후 참여할 수 있습니다']) {
    assert.ok(client.includes(text), `${text} stays`);
  }
});

// Reopened 2026-11-19: the page is an activity hub. The published banner names
// the event, a progress card counts the attendee's own answered programs, kinds
// are icon tabs, each card opens with its kind icon, and the way out is one
// quiet list. The write contracts above do not change.
test('the hub opens with the compact heading and the attendee\'s own progress', () => {
  // Reopened 2026-12-29: the one line every attendee screen wears; the picked program names the screen, the plain list is 라이브 이벤트.
  // 2026-12-21 시안 16: one event opens on its own screen and goes back to the list.
  assert.match(client, /\{focused\s*\? <AttendeeTopBar title=\{focused\.title\} titleId="engage-screen-title" href=\{listHref\} backLabel=\{listLabel\} onBack=\{keepQuestionEdit\} menu=\{photoMenu\} \/>\s*: <AttendeeTopBar title=\{waitingKind \? waitingKind\.label : homeKind \? homeKind\.label : "라이브 이벤트"\} titleId="engage-screen-title" href=\{backHref\} backLabel=\{backLabel\} \/>\}/u);
  assert.match(client, /const focused = requestedProgram \? state\.modules\.find\(\(module\) => module\.id === requestedProgram\) \?\? null : null;/u);
  assert.match(client, /\{focused \? \(\s*<>\s*<ul className=\{`\$\{styles\.moduleList\} \$\{styles\.focusedList\}`\}>\{renderModule\(focused, 0, false\)\}<\/ul>/u, 'the picked program is rendered once, alone');
  assert.match(client, /\{!focused && !waitingKind && progressTotal > 0 && !liveQuiz \?/u);
  assert.match(client, /\{!focused && !waitingKind && typeOrder\.length > 1 \?/u);
  assert.match(client, /theme: readAttendeeTheme\(slug, publicData\.workspace\)/u);
  assert.match(client, /\["poll", "quiz", "survey"\]\.includes\(module\.type\) && \(module\.status !== "CLOSED" \|\| state\.submittedModuleIds\.includes\(module\.id\)\)/u, 'only answerable programs count, from the attendee\'s own submissions');
  assert.match(client, /role="progressbar"[^>]*aria-valuenow=\{progressDone\}/u);
  assert.match(css, /\.progressBar i\s*\{[^}]*var\(--ink\)/su, 'the bar is ink, not orange');
});

test('kind tabs and cards carry a kind icon; the way out is a quiet list on the page ink', () => {
  assert.match(client, /<AttendeeIcon name=\{typeIcon\(type\)\} size=\{18\} \/>\{kindName\(type, typeLabel\(type\)\)\}/u);
  assert.match(client, /className=\{styles\.kindIcon\} aria-hidden="true"/u);
  assert.match(css, /summary span\[data-state\]\s*\{/u, 'the state chip rule no longer catches the icon');
  // Reopened 2026-11-20: the way out is AttendeeListRow rows in one soft card (white on an a2 ground).
  assert.match(client, /<AttendeeListRow icon="ticket" title="모바일 티켓" href=\{`\/event\/\$\{encodeURIComponent\(slug\)\}\/home\?view=qr`\} \/>/u);
  // Reopened 2026-12-25: the one list of an event's programs is the 프로그램 screen; the hub is left only to those who came from it.
  assert.match(client, /<AttendeeListRow icon="gift" title="게임·경품 포함 전체 참여 보기" href=\{fromPlay \? hubHref : programHref\} \/>/u, 'the plain list points at the 프로그램 screen');
  assert.match(client, /href=\{fromPlay \? hubHref : programHref\}>다른 참여 보기/u);
  assert.match(css, /\.pageFooter\s*\{[^}]*color-mix\(in srgb, var\(--ink\) 5%/su);
});

// 2026-11-29 (운영 흐름 2-3): a winner sees their own card above the plain
// winners line. Only the server's mine flag (their ticket matched the stored
// winner id) opens it — names alone never do, so namesakes stay quiet.
test('a draw winner gets their own card from the server mine flag', () => {
  assert.match(client, /result\.winners\.some\(\(winner\) => winner\.mine === true\)/u);
  assert.match(client, /entry\.mine === true \? \{ mine: true as const \} : \{\}/u, 'the flag survives parsing, never invented client-side');
  assert.match(client, /className=\{styles\.winCard\} role="status"/u);
  assert.match(client, /축하합니다, \{props\.participantName\}님/u);
  assert.match(client, /경품 지급 데스크에서 이 화면을 보여 주세요\./u);
  assert.match(client, /당첨자: \{result\.winners\.map\(\(winner\) => winner\.pending \? "공개 대기 중" : winner\.name \|\| "이름 미등록"\)\.join\(", "\)/u, 'the plain line stays below');
  assert.match(css, /\.winCard\s*\{[^}]*var\(--warning-soft\)/su);
  assert.match(css, /\.winChip\s*\{[^}]*var\(--warning\)/su);
  assert.match(client, /participantName=\{state\.participantName\}/u);
});
