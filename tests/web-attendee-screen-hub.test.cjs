'use strict';

// 참가자 화면 게시 상태 (2026-11-21 C안 허브; 2026-12-01 메뉴 구조 1단계로 탭 줄을 없앴다):
// 행사 안내 · 참여 이벤트 · 참가자 화면은 각자 레일 항목이고, 게시 상태 칩 하나를 세 화면이 공유한다.
// 게시 상태 읽기는 읽기 전용이다. 화면 안쪽·주소·게시 동작은 바뀌지 않는다.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { attendeeScreenStatuses, firstPendingTab, hasParticipationFeature, isNeverPublished } = require('../apps/web/lib/attendee-screen-status.ts');

const web = (file) => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', file), 'utf8');

const publishedPage = { pageExperience: { publishedAt: '2026-11-20T00:00:00Z', draftVersion: 3, publishedVersion: 3 } };

test('design status follows the screen: never published, differs from published, published', () => {
  const never = attendeeScreenStatuses({}, { pageExperience: { publishedAt: null, draftVersion: 1 } });
  assert.deepEqual([never[0].label, never[0].tone, never[0].pending], ['페이지 꾸미기 · 게시 전 초안', 'wait', 1]);
  const differs = attendeeScreenStatuses({}, { pageExperience: { publishedAt: 'x', draftVersion: 4, publishedVersion: 3 } });
  assert.equal(differs[0].label, '페이지 꾸미기 · 게시본과 다름');
  const same = attendeeScreenStatuses({}, publishedPage);
  assert.deepEqual([same[0].label, same[0].tone, same[0].pending], ['페이지 꾸미기 · 게시됨', 'ok', 0]);
});

// Reopened 2026-11-24 (H1): a notice that was never published is saved work (임시 저장), and one
// that was published and then taken down (게시 내림) is a deliberate choice. Neither is "게시 전".
// What waits for a publish review is a published item whose saved draft differs.
test('content status counts only published items with an unpublished edit; 임시 저장 is shown apart', () => {
  const workspace = {
    ...publishedPage,
    notices: [
      { id: 'a', title: '입장', body: '동문', published: true, pinned: false, draft: { title: '입장', body: '동문', pinned: false } },
      { id: 'b', title: '주차', body: '', published: false, pinned: false },
      { id: 'c', title: '식사', body: '12시', published: true, pinned: false, draft: { title: '식사', body: '13시', pinned: false } },
      { id: 'd', title: '내린 공지', body: '', published: false, publishedAt: '2026-11-20T00:00:00Z', pinned: false, draft: { title: '내린 공지', body: '고침', pinned: false } },
    ],
    program: [{ id: 'p', title: '개회', date: '2027-01-16', start: '09:00', end: '10:00', place: '', description: '', published: true, draft: { title: '개회', date: '2027-01-16', start: '09:00', end: '10:00', place: '', description: '' } }],
  };
  const content = attendeeScreenStatuses({}, workspace)[1];
  assert.deepEqual([content.label, content.tone, content.pending, content.drafts], ['안내 내용 · 게시 전 1건 · 임시 저장 1건', 'wait', 1, 1]);
  assert.equal(isNeverPublished(workspace.notices[1]), true);
  assert.equal(isNeverPublished(workspace.notices[3]), false, 'a taken-down notice was published once');
  assert.equal(isNeverPublished(workspace.notices[0]), false);
  const onlyDrafts = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[1]], program: [] })[1];
  assert.deepEqual([onlyDrafts.label, onlyDrafts.tone, onlyDrafts.pending], ['안내 내용 · 임시 저장 1건', 'neutral', 0]);
  const takenDown = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[3]], program: [] })[1];
  assert.equal(takenDown.pending, 0, 'a deliberate 게시 내림 never waits');
  const clean = attendeeScreenStatuses({}, { ...publishedPage, notices: [workspace.notices[0]], program: [] })[1];
  assert.deepEqual([clean.label, clean.tone], ['안내 내용 · 게시됨', 'ok']);
  const empty = attendeeScreenStatuses({}, { ...publishedPage, notices: [], program: [] })[1];
  assert.deepEqual([empty.label, empty.tone, empty.pending], ['안내 내용 · 등록 없음', 'neutral', 0]);
});

test('programs status appears only for events with a participation feature and never counts as pending', () => {
  const withoutFeature = attendeeScreenStatuses({ features: ['screen'] }, publishedPage);
  assert.deepEqual(withoutFeature.map((item) => item.tab), ['design', 'content']);
  assert.equal(hasParticipationFeature({ features: ['draw'] }), true);
  assert.equal(hasParticipationFeature({ features: ['screen'] }), false);

  // Reopened 2026-11-22: the programs line counts only modules of features that are on, so a module carries its type.
  const workspace = { ...publishedPage, notices: [], program: [], modules: [{ type: 'poll', status: 'OPEN' }] };
  const programs = attendeeScreenStatuses({ features: ['poll', 'draw'] }, workspace, ['DRAFT', 'DRAFT'])[2];
  assert.deepEqual([programs.label, programs.tone, programs.pending], ['참여 프로그램 · 준비 중 2건', 'neutral', 0]);
  const running = attendeeScreenStatuses({ features: ['poll'] }, workspace)[2];
  assert.equal(running.label, '참여 프로그램 · 진행 중 1건');
  const none = attendeeScreenStatuses({ features: ['poll'] }, { ...publishedPage, modules: [] })[2];
  assert.equal(none.label, '참여 프로그램 · 없음');
});

test('the one-click review targets the first tab with something waiting', () => {
  const edited = { id: 'b', title: 't', body: '', published: true, draft: { title: 't', body: '고침', pinned: false } };
  const waiting = attendeeScreenStatuses({}, { pageExperience: { publishedAt: null, draftVersion: 1 }, notices: [edited], program: [] });
  // Reopened 2026-11-22: tabCount is what the linked tab itself holds (count stays the hub-wide total).
  assert.deepEqual(firstPendingTab(waiting), { tab: 'design', count: 2, tabCount: 1 });
  const onlyContent = attendeeScreenStatuses({}, { ...publishedPage, notices: [edited], program: [] });
  // source: the 행사 안내 sub-tab that holds it (the hub links straight to it).
  assert.deepEqual(firstPendingTab(onlyContent), { tab: 'content', count: 1, tabCount: 1, source: 'notice' });
  assert.equal(firstPendingTab(attendeeScreenStatuses({}, publishedPage)), null);
  // 2026-12-25: a design nobody has saved yet is the standard page attendees already see, not something waiting.
  assert.equal(firstPendingTab(attendeeScreenStatuses({}, { pageExperience: {} })), null);
  assert.deepEqual([attendeeScreenStatuses({}, {})[0].label, attendeeScreenStatuses({}, {})[0].tone], ['페이지 꾸미기 · 기본 디자인', 'neutral']);
});

// Review fix 2026-12-01: focus never drops to <body> when a hub control unmounts, and the design header's
// 게시 검토 stays truthful while the user has unsaved work.
test('polish 2026-12-02: the design tab puts the phone on the right, like the 안내 내용 tab', () => {
  const css = web('app/console/events/[id]/page/studio.module.css');
  assert.match(css, /\.studio \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\) 300px;/u);
  assert.match(css, /\.studio > \.panel \{ grid-column: 1; grid-row: 1; \}\s*\.studio > \.stage \{ grid-column: 2; grid-row: 1; \}/u);
  assert.match(css.slice(css.indexOf('@media (max-width: 900px)')), /\.studio > \.panel, \.studio > \.stage \{ grid-column: auto; grid-row: auto; \}/u, 'below 900px the phone leaves the page and the stack keeps its DOM order');
});

test('times on 화면 꾸미기 read as M월 D일 (요일) 오전/오후; the year only when it is not this year', () => {
  const { formatDayTime } = require('../apps/web/lib/screen-hub-date.ts');
  const now = new Date(2026, 10, 24, 12);
  assert.equal(formatDayTime(new Date(2027, 0, 16, 9, 0).toISOString(), now), '2027년 1월 16일 (토) 오전 9:00');
  assert.equal(formatDayTime('not a date', now), 'not a date');
  assert.equal(formatDayTime(new Date(2026, 10, 24, 15, 7).toISOString(), now), '11월 24일 (화) 오후 3:07');
  assert.equal(formatDayTime(new Date(2026, 10, 24, 0, 5).toISOString(), now), '11월 24일 (화) 오전 12:05');
});

test('reopened 2026-11-24: banner pictures are shrunk in the browser instead of refused at 600KB', () => {
  const theme = web('app/console/events/[id]/page/ThemeWorkspace.tsx');
  assert.match(theme, /import \{ fitImage \} from "\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/lib\/image-fit";/);
  assert.match(theme, /fitted = await fitImage\(file\);/);
  assert.doesNotMatch(theme, /배너 이미지는 600KB 이하로 올려주세요/);
  assert.match(theme, /사진을 자동으로 줄여 올렸습니다/);
});
