'use strict';

// 참가자 명단의 그룹·출입·티켓 필터는 「필터」 토글이 여는 겹침 카드(#roster-advanced-filters) 안의
// 단일 선택 칩(네이티브 radio)이다. 감사는 사람이 하듯 카드를 열고 칩을 눌러 고른다.
const GROUPS = {
  group: 'roster-group-label',
  attendance: 'roster-attendance-label',
  ticket: 'roster-ticket-label',
};

function rosterFilterGroup(page, kind) {
  return page.locator(`#roster-advanced-filters [role="radiogroup"][aria-labelledby="${GROUPS[kind]}"]`);
}

// value는 필터 값 그대로다(''=전체, NOT_ENTERED·INSIDE·LEFT·REVIEW, 'review', 그룹 이름).
function rosterFilterRadio(page, kind, value) {
  return rosterFilterGroup(page, kind).locator(`input[type="radio"][value="${String(value).replace(/["\\]/g, '\\$&')}"]`);
}

async function openRosterFilters(page) {
  const toggle = page.locator('#roster-filter-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await page.locator('#roster-advanced-filters').waitFor({ state: 'visible' });
}

async function closeRosterFilters(page) {
  if ((await page.locator('#roster-filter-toggle').getAttribute('aria-expanded')) === 'true') {
    await page.locator('#roster-filter-done').click();
  }
  await page.locator('#roster-advanced-filters').waitFor({ state: 'hidden' });
}

// 카드가 닫혀 있어도 읽을 수 있다(선택된 radio의 value). 눌린 칩이 없으면 기다리지 않고 null이다.
async function rosterFilterValue(page, kind) {
  const checked = rosterFilterGroup(page, kind).locator('input[type="radio"]:checked');
  return (await checked.count()) ? checked.first().getAttribute('value') : null;
}

// 카드를 열고 칩을 누른다. 기본은 「N명 보기」로 닫는다(목록이 가려지지 않게).
async function chooseRosterFilter(page, kind, value, { keepOpen = false } = {}) {
  await openRosterFilters(page);
  await rosterFilterRadio(page, kind, value).check();
  if (!keepOpen) await closeRosterFilters(page);
}

// 알약의 접근 이름(「필터 N개 적용 중」, 배지 숫자 뒤의 읽기 전용 글자 포함)과 화면에 보이는 배지 숫자.
async function rosterFilterPillName(page) {
  return (await page.locator('#roster-filter-toggle').evaluate(el => el.textContent)).replace(/\s+/g, ' ').trim();
}
async function rosterFilterBadge(page) {
  const badge = page.locator('#roster-filter-toggle [class*="filterBadge"]');
  return (await badge.count()) ? badge.first().evaluate(el => el.firstChild.textContent) : null;
}

module.exports = { rosterFilterPillName, rosterFilterBadge, rosterFilterGroup, rosterFilterRadio, openRosterFilters, closeRosterFilters, rosterFilterValue, chooseRosterFilter };
