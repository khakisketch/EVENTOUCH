'use strict';

// 역할별 여정의 "첫 화면" 계측기.
//
// 계약: 화면마다 "다음 행동"은 스크롤 없이 첫 화면에 있어야 하고, 그 행동은 표시·활성이며
// 가려지지 않아야 한다. 아래 시나리오 목록이 그 계약의 현재 판본이다(화면·역할·뷰포트를
// 바꾸면 목록도 바꾼다). 배경 판단은 계획 `.omc/plans/2026-11-30-eventouch-ux-journeys.md`
// 4.2의 V(기하·적중) 판정을 따른다.
//
// 실제 렌더에서 잰다. 한 시나리오 = (역할 · 행사 단계 · 뷰포트 · 화면). 각 대상에 대해
//   - present / visible / enabled(계획 4.2의 "표시·활성")
//   - 첫 화면 안 여부(visualViewport offset 반영, 아래 여유 8px)
//   - 중심 + 네 모서리 안쪽 점의 elementFromPoint가 자신/자손인지
//   - 조상 중첩 스크롤, 문서/시각 뷰포트/조상 스크롤 위치
//   - rect가 두 프레임 연속 같은지(로딩 골격에서 잰 값이 통과하지 않게)
// 를 기록하고, 시나리오 단위로 가로 넘침·런타임 오류·API 5xx를 확인한다.
//
// 두 가지 모드가 있다.
//   EVENTOUCH_FOLD_MODE=baseline (기본) — 기록만 한다. 기준선 JSON을 남기고 exit 0.
//   EVENTOUCH_FOLD_MODE=target          — `expect: 'first-screen'` 대상을 실제로 요구한다.
//                                          활성·첫 화면·적중·중첩 스크롤 없음·스크롤 0을 모두 본다.
//
// V0/V1 구분(계획 4.2·4.3): V0은 초기 진입 상태에서, V1은 의도된 선행 선택 뒤에 잰다.
// 선행 선택도 스크롤 없이 한다(select 값을 직접 바꾸고 change 이벤트).
// locator.click()/scrollIntoView는 쓰지 않는다(자동 스크롤이 실패를 가린다).
//
// D(무스크롤 조작의 결과 판정)는 이 스크립트의 범위가 아니다. 쓰기 결과·대화상자 포커스는
// 기존 여정 감사(web-live-mode-audit 등)가 명령·영수증 단위로 본다. 여기서는 클릭이
// 스크롤을 일으키지 않는다는 것까지만 다룬다.
//
// 격리 규칙은 다른 감사와 같다: audit-fixture가 소유한 랜덤 스키마만 쓰고, 운영 DB·볼륨·
// 자격증명에는 접근하지 않는다. 실기기·실발송·고객 수용은 이 스크립트로 대체되지 않는다.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { prepareCaptureDir, ensureRunTmpDir, defaultCaptureDir, runStamp } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { menuTitle } = require('./ui-journey-helpers.cjs');

const MODE = process.env.EVENTOUCH_FOLD_MODE === 'target' ? 'target' : 'baseline';
const SCENARIO_FILTER = process.env.EVENTOUCH_FOLD_SCENARIO || '';

// 4.1 뷰포트. 1024는 고객이 승인한 폭이 아니라 보수적 가정이다(D-W).
const VIEW = {
  operator: { width: 1440, height: 900 },
  operatorNarrow: { width: 1024, height: 768 },
  operatorShort: { width: 1024, height: 660 },
  phone: { width: 390, height: 844 },
  phoneShort: { width: 390, height: 664 },
};

const liveReady = (page) => page.locator('[data-live-room]').waitFor();
const consoleReady = (page, pageId) => page.locator(`[data-console-page="${pageId}"]`).waitFor();

// 4.3 행렬 중 이번 계측이 다루는 칸. `deferred`는 계획에 있으나 아직 target 게이트로
// 걸지 않은 칸이며, 리포트에 그대로 남겨 감추지 않는다.
const SCENARIOS = [
  {
    id: 'live-narrow',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operatorNarrow,
    label: '현장 모드 1024×768',
    path: ({ eventId }) => `/console/events/${eventId}/live`,
    ready: liveReady,
    targets: [
      { name: '출력 선택', phase: 'V0', expect: 'first-screen', locator: (page) => page.locator('#live-display-pick') },
      { name: '열린 퀴즈 주 조작', phase: 'V0', expect: 'first-screen', locator: (page) => page.locator('[data-live-pane="stage"]').getByRole('button', { name: '마감하고 정답 공개', exact: true }) },
      { name: '송출 적용', phase: 'V1', expect: 'first-screen', pick: true, locator: (page) => page.getByRole('button', { name: '출력 적용', exact: true }) },
    ],
  },
  {
    id: 'live-short',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operatorShort,
    label: '현장 모드 1024×660',
    path: ({ eventId }) => `/console/events/${eventId}/live`,
    ready: liveReady,
    targets: [
      { name: '출력 선택', phase: 'V0', expect: 'first-screen', locator: (page) => page.locator('#live-display-pick') },
      { name: '열린 퀴즈 주 조작', phase: 'V0', expect: 'first-screen', locator: (page) => page.locator('[data-live-pane="stage"]').getByRole('button', { name: '마감하고 정답 공개', exact: true }) },
      { name: '송출 적용', phase: 'V1', expect: 'first-screen', pick: true, locator: (page) => page.getByRole('button', { name: '출력 적용', exact: true }) },
    ],
  },
  {
    id: 'live-wide',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operator,
    label: '현장 모드 1440×900',
    path: ({ eventId }) => `/console/events/${eventId}/live`,
    ready: liveReady,
    maxTop: { '송출 적용': 686 },
    targets: [
      { name: '출력 선택', phase: 'V0', locator: (page) => page.locator('#live-display-pick') },
      { name: '송출 적용', phase: 'V1', pick: true, locator: (page) => page.getByRole('button', { name: '출력 적용', exact: true }) },
    ],
  },
  {
    id: 'overview-ready',
    role: 'manager',
    stage: 'READY',
    viewport: VIEW.operatorNarrow,
    label: '운영 현황 1024×768 (준비)',
    path: ({ eventId }) => `/console/events/${eventId}`,
    ready: (page) => consoleReady(page, 'overview'),
    targets: [
      { name: '단계 전환 행동', expect: 'first-screen', locator: (page) => page.locator('[data-console-page="overview"]').getByRole('link', { name: /진행 중으로 전환|단계로 전환|단계 설정/ }).first() },
      { name: '준비 현황', locator: (page) => page.locator('[data-console-page="overview"] [role="progressbar"][aria-label^="필수 항목"]') },
      // 2026-12-14 (AF6): 진행 단계 카드가 개요 맨 위에 있고 단계 전환은 거기서 한다. 단계 막대는 첫 화면 안에 있어야 한다.
      { name: '진행 단계 카드', expect: 'first-screen', locator: (page) => page.locator('section#event-stage') },
    ],
  },
  {
    id: 'overview-live',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operatorNarrow,
    label: '운영 현황 1024×768 (진행 중)',
    path: ({ eventId }) => `/console/events/${eventId}`,
    ready: (page) => consoleReady(page, 'overview'),
    targets: [
      // 2.2 표의 LIVE 주 행동은 현장 접수·입장 하나다(2026-12-14 AF1: 현장 모드는 메뉴에서 빠지고 개요의 「체크In/Out 펄스 열기」가 그 자리다). "지금 할 일"은 그 아래 기록만 한다.
      { name: '단계별 주 행동', expect: 'first-screen', locator: (page) => page.locator('[data-console-page="overview"]').getByRole('link', { name: `${menuTitle('operations')} 열기`, exact: true }) },
      { name: '지금 할 일', locator: (page) => page.locator('#event-now-heading') },
    ],
  },
  {
    id: 'overview-live-short',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operatorShort,
    label: '운영 현황 1024×660 (진행 중)',
    path: ({ eventId }) => `/console/events/${eventId}`,
    ready: (page) => consoleReady(page, 'overview'),
    targets: [
      { name: '단계별 주 행동', expect: 'first-screen', locator: (page) => page.locator('[data-console-page="overview"]').getByRole('link', { name: `${menuTitle('operations')} 열기`, exact: true }) },
    ],
  },
  {
    id: 'settings-ready',
    role: 'manager',
    stage: 'READY',
    viewport: { width: 1280, height: 900 },
    label: '행사 설정 1280×900 (준비)',
    path: ({ eventId }) => `/console/events/${eventId}/settings`,
    // 2026-12-14 (AF6): 행사 설정 is two tabs (기본 정보 · 운영 기능); this scenario measures the 운영 기능 tab (신청 접수는 참가자 › 참가 접수, 진행 단계는 개요).
    ready: async (page) => { await page.getByRole('tab', { name: '운영 기능', exact: true }).click(); await page.locator('#settings-features').waitFor(); },
    targets: [
      { name: '사용 기능 구역', expect: 'first-screen', locator: (page) => page.locator('#settings-features') },
      // 진행 단계 탭은 없어졌다(단계 전환은 개요 카드). 남은 두 탭 중 다른 하나를 같은 자리에서 잰다.
      { name: '기본 정보 탭', locator: (page) => page.getByRole('tab', { name: '기본 정보', exact: true }) },
      { name: '첫 설정 구역', locator: (page) => page.locator('[data-console-page="settings"] section').first() },
    ],
  },
  {
    id: 'settings-ended-phone',
    role: 'manager',
    stage: 'ENDED',
    viewport: VIEW.phone,
    label: '행사 설정 390×844 (종료)',
    path: ({ eventId }) => `/console/events/${eventId}/settings`,
    ready: (page) => consoleReady(page, 'settings'),
    targets: [
      // 계획 2.5: ENDED 설정 첫 화면에 "보고서로 가는 행동". 2026-12-01에 들어와 게이트로 건다.
      // 콘솔 레일에도 '결과 보고서' 링크가 있어 화면 안 마무리 구역으로 좁힌다.
      { name: '보고서로 가는 행동', expect: 'first-screen', locator: (page) => page.locator('section[aria-labelledby="settings-wrapup"]').getByRole('link', { name: '결과 보고서 만들기', exact: true }) },
      { name: '설정 첫 구역', locator: (page) => page.locator('[data-console-page="settings"] section').first() },
    ],
  },
  {
    id: 'settings-ended-wide',
    role: 'manager',
    stage: 'ENDED',
    viewport: { width: 1280, height: 900 },
    label: '행사 설정 1280×900 (종료)',
    path: ({ eventId }) => `/console/events/${eventId}/settings`,
    ready: (page) => consoleReady(page, 'settings'),
    targets: [
      { name: '보고서로 가는 행동', expect: 'first-screen', locator: (page) => page.locator('section[aria-labelledby="settings-wrapup"]').getByRole('link', { name: '결과 보고서 만들기', exact: true }) },
      { name: '운영 기능 탭', locator: (page) => page.getByRole('tab', { name: '운영 기능', exact: true }) },
    ],
  },
  {
    id: 'reports-ended',
    role: 'manager',
    stage: 'ENDED',
    viewport: VIEW.operatorNarrow,
    label: '결과 보고서 1024×768 (종료)',
    path: ({ eventId }) => `/console/events/${eventId}/reports`,
    ready: (page) => consoleReady(page, 'reports'),
    targets: [
      { name: '보고서 만들기', expect: 'first-screen', locator: (page) => page.getByRole('button', { name: /보고서 만들기/ }).first() },
      { name: '내보내기', deferred: true, locator: (page) => page.getByRole('button', { name: /내보내기/ }).first() },
    ],
  },
  {
    id: 'operations-live',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operatorNarrow,
    label: '출입 관리 1024×768 (진행 중)',
    path: ({ eventId }) => `/console/events/${eventId}/operations`,
    ready: (page) => page.getByRole('heading', { name: menuTitle('operations') }).waitFor({ state: 'attached' }),
    targets: [
      // 콘솔 출입 관리는 공용 데스크 업무를 임베드한다. 첫 화면 조작은 방향 전환과 이름 찾기다
      // (2026-12-01 측정: y46 방향 전환, y665 이름으로 찾기).
      { name: '입장·퇴장 전환', expect: 'first-screen', locator: (page) => page.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '입장', exact: true }) },
      { name: '이름으로 찾기', expect: 'first-screen', locator: (page) => page.getByRole('button', { name: /^이름으로 찾기/ }).first() },
    ],
  },
  {
    id: 'operations-wide',
    role: 'manager',
    stage: 'LIVE',
    viewport: VIEW.operator,
    label: '출입 관리 1440×900 (진행 중)',
    path: ({ eventId }) => `/console/events/${eventId}/operations`,
    ready: (page) => page.getByRole('heading', { name: menuTitle('operations') }).waitFor({ state: 'attached' }),
    targets: [
      { name: '입장·퇴장 전환', expect: 'first-screen', locator: (page) => page.getByRole('group', { name: '찍으면 처리할 일' }).getByRole('button', { name: '입장', exact: true }) },
    ],
  },
  {
    id: 'staff-desk-phone',
    role: 'staff',
    stage: 'LIVE',
    viewport: VIEW.phone,
    label: '스태프 데스크 390×844',
    path: ({ eventId }) => `/staff/events/${eventId}`,
    ready: (page) => page.locator('#staff-desk').waitFor(),
    targets: [
      { name: '카메라 켜기', expect: 'first-screen', locator: (page) => page.getByRole('button', { name: /카메라 켜기/ }).first() },
    ],
  },
  {
    id: 'staff-desk-phone-short',
    role: 'staff',
    stage: 'LIVE',
    viewport: VIEW.phoneShort,
    label: '스태프 데스크 390×664',
    path: ({ eventId }) => `/staff/events/${eventId}`,
    ready: (page) => page.locator('#staff-desk').waitFor(),
    targets: [
      { name: '카메라 켜기', expect: 'first-screen', locator: (page) => page.getByRole('button', { name: /카메라 켜기/ }).first() },
    ],
  },
  {
    id: 'attendee-home-phone',
    role: 'public',
    stage: 'READY',
    viewport: VIEW.phone,
    label: '참가자 홈 390×844 (준비)',
    path: ({ slug }) => `/event/${slug}/home`,
    ready: (page) => page.locator('[data-layout]').first().waitFor(),
    targets: [
      { name: '첫 메뉴', expect: 'first-screen', locator: (page) => page.locator('nav[aria-label="참가 메뉴"] a[href], nav[aria-label="참가 메뉴"] button').first() },
      { name: '잠긴 메뉴', locator: (page) => page.locator('nav[aria-label="참가 메뉴"] [data-needs-ticket]').first() },
    ],
  },
  {
    id: 'attendee-home-phone-short',
    role: 'public',
    stage: 'READY',
    viewport: VIEW.phoneShort,
    label: '참가자 홈 390×664 (준비)',
    path: ({ slug }) => `/event/${slug}/home`,
    ready: (page) => page.locator('[data-layout]').first().waitFor(),
    targets: [
      { name: '첫 메뉴', expect: 'first-screen', locator: (page) => page.locator('nav[aria-label="참가 메뉴"] a[href], nav[aria-label="참가 메뉴"] button').first() },
    ],
  },
];

// 무대에 열린 퀴즈·투표가 있어야 "지금 조작할 것"의 위치를 잰다. 기본 픽스처는
// 기능 플래그에 quiz/survey가 없고 열린 모듈도 없다.
async function seedOpenModules(f) {
  const crypto = require('node:crypto');
  const call = async (command, payload) => {
    const response = await f.helpers.requestJson(f.harness.baseUrl, `/api/events/${f.eventId}/commands`, {
      method: 'POST', cookie: f.manager.cookie, body: { commandId: crypto.randomUUID(), command, payload },
    });
    if (response.status < 200 || response.status >= 300) throw new Error(`seed ${command}: ${response.status} ${JSON.stringify(response.json)}`);
    return response.json;
  };
  await call('event.features', { features: ['venue', 'poll', 'quiz', 'qa', 'survey', 'draw', 'reward', 'screen'] });
  const quiz = (await call('module.save', { type: 'quiz', title: '오프닝 OX 퀴즈', options: ['O', 'X'], answer: 'O' })).module;
  await call('module.status', { id: quiz.id, status: 'OPEN' });
  const poll = (await call('module.save', { type: 'poll', title: '가장 기대되는 세션은?', options: ['기조 발표', '분과 세션 A', '워크숍'] })).module;
  await call('module.status', { id: poll.id, status: 'OPEN' });
  await call('display.set', { type: 'poll', moduleId: poll.id });
  return { quiz, poll };
}

// 페이지 안에서 한 번에 재는 측정기. visualViewport offset을 반영하고,
// elementFromPoint는 뷰포트 좌표를 쓰므로 rect를 그대로 넘긴다.
function inspectNode(node) {
  // 이 함수는 페이지 안에서 실행되므로 바깥 스코프의 도우미를 쓸 수 없다.
  const classOf = (target) => (typeof target.className === 'string' ? target.className : (target.getAttribute && target.getAttribute('class')) || '');
  const rect = node.getBoundingClientRect();
  const view = window.visualViewport;
  const offsetTop = view ? view.offsetTop : 0;
  const offsetLeft = view ? view.offsetLeft : 0;
  const viewHeight = view ? view.height : window.innerHeight;
  const viewWidth = view ? view.width : window.innerWidth;
  const top = rect.top - offsetTop;
  const bottom = rect.bottom - offsetTop;
  const left = rect.left - offsetLeft;
  const right = rect.right - offsetLeft;

  // 중심 + 네 모서리 안쪽 점. 중심 하나만 보면 일부만 덮는 고정 띠를 놓친다.
  // 모서리 반경(보통 12~16px) 안쪽으로 들어가야 부모가 잡히지 않는다.
  const insetX = Math.max(8, Math.min(24, rect.width / 4));
  const insetY = Math.max(8, Math.min(24, rect.height / 4));
  const points = [
    [rect.left + rect.width / 2, rect.top + rect.height / 2],
    [rect.left + insetX, rect.top + insetY],
    [rect.right - insetX, rect.top + insetY],
    [rect.left + insetX, rect.bottom - insetY],
    [rect.right - insetX, rect.bottom - insetY],
  ];
  const hits = points.map(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return {
      own: Boolean(hit) && (hit === node || node.contains(hit)),
      tag: hit ? `${hit.tagName.toLowerCase()}${classOf(hit) ? `.${classOf(hit).split(' ')[0]}` : ''}` : null,
    };
  });

  const nested = [];
  let ancestorScroll = 0;
  for (let parent = node.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
    ancestorScroll += parent.scrollTop + parent.scrollLeft;
    const style = getComputedStyle(parent);
    const scrollsY = /auto|scroll/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1;
    const scrollsX = /auto|scroll/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1;
    if (scrollsY || scrollsX) nested.push(`${parent.tagName.toLowerCase()}.${classOf(parent).split(' ')[0] || '-'}`);
  }

  const disabled = node.disabled === true
    || node.getAttribute('aria-disabled') === 'true'
    || Boolean(node.closest && node.closest('[aria-disabled="true"]'))
    || Boolean(node.closest && node.closest('fieldset[disabled]'));

  return {
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    top: Math.round(top),
    bottom: Math.round(bottom),
    left: Math.round(left),
    right: Math.round(right),
    viewWidth: Math.round(viewWidth),
    viewHeight: Math.round(viewHeight),
    inFirstScreen: top >= -0.5 && bottom <= viewHeight - 8 + 0.5 && left >= -0.5 && right <= viewWidth + 0.5,
    enabled: !disabled,
    hitOwn: hits.every((hit) => hit.own),
    hitBlockedBy: hits.filter((hit) => !hit.own).map((hit) => hit.tag).filter(Boolean).slice(0, 2),
    nestedScroll: nested,
    documentScrollY: window.scrollY,
    visualViewportPageTop: view ? view.pageTop : window.scrollY,
    ancestorScroll,
    documentOverflowX: document.documentElement.scrollWidth - window.innerWidth,
    text: (node.innerText || node.getAttribute('aria-label') || '').trim().slice(0, 60),
  };
}

// 같은 rect가 두 프레임 연속 나올 때까지 기다린다. 로딩 골격에서 잰 값이 통과하지 않게.
async function stableBox(locator) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const first = await locator.boundingBox();
    if (!first) return false;
    await locator.page().evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const second = await locator.boundingBox();
    if (second && Math.abs(first.y - second.y) <= 1 && Math.abs(first.x - second.x) <= 1 && Math.abs(first.height - second.height) <= 1) return true;
  }
  return false;
}

async function measureTarget(locator) {
  if (await locator.count() === 0) return { present: false };
  const visibleMatch = locator.filter({ visible: true }).first();
  if (await visibleMatch.count() === 0) return { present: true, visible: false };
  const stable = await stableBox(visibleMatch);
  return { present: true, visible: true, stable, ...(await visibleMatch.evaluate(inspectNode)) };
}

// V1 선행 선택: select 값을 직접 바꾸고 change를 보낸다. 자동 스크롤 없이, 현재 출력과
// 다른 유효 선택이 될 때까지 option을 차례로 시도한다.
async function pickDifferentDisplay(page) {
  const before = await page.evaluate(() => ({ y: window.scrollY, pageTop: window.visualViewport ? window.visualViewport.pageTop : window.scrollY }));
  const picked = await page.evaluate(async () => {
    const select = document.querySelector('#live-display-pick');
    if (!select) return null;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    const nextTick = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const option of Array.from(select.options)) {
      setter.call(select, option.value);
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await nextTick();
      const button = Array.from(document.querySelectorAll('button')).find((node) => node.textContent.trim() === '출력 적용');
      if (button && !button.disabled) return { value: option.value, label: option.textContent.trim() };
    }
    return null;
  });
  const after = await page.evaluate(() => ({ y: window.scrollY, pageTop: window.visualViewport ? window.visualViewport.pageTop : window.scrollY }));
  return { picked, scrolled: after.y !== before.y || after.pageTop !== before.pageTop };
}

function gitHead() {
  try {
    return execFileSync('git', ['-C', path.join(__dirname, '..'), 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function buildId() {
  try {
    return fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', '.next', 'BUILD_ID'), 'utf8').trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  const root = process.env.EVENTOUCH_CAPTURE_ROOT || defaultCaptureDir(`ux-fold-${runStamp()}`);
  const out = prepareCaptureDir(path.join(root, 'ux-fold'));
  process.env.TMPDIR = ensureRunTmpDir(out);

  const scenarios = SCENARIOS.filter((scenario) => !SCENARIO_FILTER || scenario.id.includes(SCENARIO_FILTER));
  if (!scenarios.length) throw new Error(`no scenario matches ${SCENARIO_FILTER}`);
  if (process.env.EVENTOUCH_FOLD_SELFTEST === '1') {
    // 게이트 자체가 실패를 실패로 만드는지 확인하는 자체 검사. 없는 요소를 first-screen으로
    // 요구하므로 target 모드는 반드시 exit 1이어야 한다(거짓 통과 감시).
    scenarios[0].targets = [
      ...scenarios[0].targets,
      { name: '자체 검사(항상 없음)', expect: 'first-screen', locator: (page) => page.locator('[data-selftest-missing]') },
    ];
  }

  const results = [];
  const failures = [];
  const report = {
    mode: MODE,
    capturedAt: new Date().toISOString(),
    gitHead: gitHead(),
    buildId: buildId(),
    results,
    failures,
    deferred: scenarios.flatMap((scenario) => scenario.targets.filter((target) => target.deferred).map((target) => `${scenario.id}/${target.name}`)),
  };
  const reportPath = path.join(out, `fold-${MODE}.json`);

  let f;
  let browser;

  const setStage = async (stage) => {
    await f.harness.database.query(
      "UPDATE events SET payload=jsonb_set(payload, '{stage}', to_jsonb($2::text)), revision=revision+1 WHERE id=$1",
      [f.eventId, stage],
    );
  };

  try {
    f = await startAuditFixture();
    await seedOpenModules(f);
    browser = await launchBrowser();

    for (const scenario of scenarios) {
      await setStage(scenario.stage);
      const context = await browser.newContext({
        viewport: scenario.viewport,
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        reducedMotion: 'reduce',
      });
      if (scenario.role !== 'public') {
        await context.addCookies([{ ...cookieForContext(f, scenario.role), url: f.baseUrl }]);
      }
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const pageErrors = [];
      const consoleErrors = [];
      const apiErrors = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      page.on('console', (message) => {
        // 리소스 404(픽스처에 없는 장식 이미지 등)는 기록만 하고 실패로 세지 않는다.
        // 잡지 못한 예외(pageerror)만 런타임 오류다.
        if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200));
      });
      page.on('response', (response) => {
        if (response.status() >= 500) apiErrors.push(`${response.status()} ${response.url().slice(0, 120)}`);
      });

      const entry = { id: scenario.id, label: scenario.label, viewport: scenario.viewport, stage: scenario.stage, targets: [] };
      try {
        // 로딩 골격이 아니라 데이터가 붙은 화면을 재야 한다. 폴링하는 화면이 있어
        // networkidle은 실패해도 넘어가고, `ready` 표식으로 실제 렌더를 확인한다.
        await page.goto(`${f.baseUrl}${scenario.path(f)}`, { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        await scenario.ready(page);

        entry.pageLength = await page.evaluate(() => document.documentElement.scrollHeight);
        entry.overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        entry.pageErrors = pageErrors.slice(0, 5);
        entry.consoleErrors = consoleErrors.slice(0, 5);
        entry.apiErrors = apiErrors.slice(0, 5);

        // V1 대상이 있으면 선행 선택을 먼저 하고, 그 선택이 스크롤을 일으키지 않았는지 남긴다.
        if (scenario.targets.some((target) => target.pick)) {
          const pick = await pickDifferentDisplay(page);
          entry.pick = { value: (pick.picked && pick.picked.label) || null, scrolled: pick.scrolled };
          if (!pick.picked) failures.push(`${scenario.id}: V1 선행 선택을 만들지 못했다(현재 출력과 다른 유효 선택 없음)`);
          if (pick.scrolled) failures.push(`${scenario.id}: V1 선행 선택이 스크롤을 일으켰다`);
        }

        for (const target of scenario.targets) {
          const measured = await measureTarget(target.locator(page));
          entry.targets.push({ name: target.name, phase: target.phase || 'V0', deferred: Boolean(target.deferred), ...measured });

          if (MODE !== 'target' || target.expect !== 'first-screen' || target.deferred) continue;
          const where = `${scenario.id}/${target.name}`;
          if (!measured.present) { failures.push(`${where}: 없음`); continue; }
          if (measured.visible === false) { failures.push(`${where}: 숨김`); continue; }
          if (!measured.stable) failures.push(`${where}: rect가 안정되지 않음`);
          if (!measured.enabled) failures.push(`${where}: 비활성`);
          if (!measured.inFirstScreen) failures.push(`${where}: 첫 화면 밖(y=${measured.top}, 화면 ${measured.viewHeight})`);
          if (!measured.hitOwn) failures.push(`${where}: 가림(${measured.hitBlockedBy.join(', ')})`);
          if (measured.nestedScroll.length) failures.push(`${where}: 중첩 스크롤(${measured.nestedScroll.join(', ')})`);
          if (measured.documentScrollY !== 0 || measured.visualViewportPageTop !== 0 || measured.ancestorScroll !== 0) {
            failures.push(`${where}: 스크롤된 상태(doc=${measured.documentScrollY}, vv=${measured.visualViewportPageTop}, 조상=${measured.ancestorScroll})`);
          }
          const cap = scenario.maxTop && scenario.maxTop[target.name];
          if (cap !== undefined && measured.top > cap) failures.push(`${where}: y=${measured.top} > ${cap}`);
        }

        // T2 가로 스크롤 0.
        if (entry.overflowX > 0) failures.push(`${scenario.id}: 가로 넘침 ${entry.overflowX}px`);
        if (entry.apiErrors.length) failures.push(`${scenario.id}: API 오류 ${entry.apiErrors.join(' · ')}`);
        if (entry.pageErrors.length) failures.push(`${scenario.id}: 런타임 오류 ${entry.pageErrors.join(' · ')}`);
      } catch (error) {
        entry.error = String(error.message || error).split('\n')[0];
        failures.push(`${scenario.id}: 측정 불가 — ${entry.error}`);
        if (pageErrors.length) failures.push(`${scenario.id}: 런타임 오류 ${pageErrors.join(' · ')}`);
      } finally {
        results.push(entry);
        const describe = (target) => {
          if (!target.present) return '없음';
          if (target.visible === false) return '숨김';
          const state = target.enabled === false ? '·비활성' : '';
          return target.inFirstScreen ? `화면안 y${target.top}${state}` : `아래 y${target.top}/${target.viewHeight}${state}`;
        };
        console.log(`[${scenario.id}] ${scenario.label} — ${entry.targets.map((target) => `${target.name}=${describe(target)}`).join(' · ')}${entry.error ? ` · 실패: ${entry.error}` : ''}`);
        await page.screenshot({ path: path.join(out, `${scenario.id}.png`), fullPage: true }).catch(() => {});
        await context.close().catch(() => {});
      }
    }
  } finally {
    // 리포트는 오류가 있어도 남긴다. 디렉터리는 prepareCaptureDir가 이미 만들었고,
    // 여기서 recursive mkdir을 하지 않는다(capture-privacy 계약).
    try {
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    } catch (error) {
      console.error(`리포트를 쓰지 못했습니다: ${error.message}`);
    }
    try { if (browser) await browser.close(); } catch (error) { console.error(`브라우저 정리 실패: ${error.message}`); }
    try { if (f) await f.close(); } catch (error) { console.error(`픽스처 정리 실패: ${error.message}`); }
  }

  if (MODE === 'target' && failures.length) {
    console.error(`\nux-journey-fold-audit: ${failures.length}건 미달`);
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    assert.fail(`${failures.length} failures`);
  }
  console.log(`\nux-journey-fold-audit (${MODE}): ${results.length} 시나리오 · ${results.reduce((sum, entry) => sum + entry.targets.length, 0)} 대상; ${reportPath}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
