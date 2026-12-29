'use strict';

// 참가자 명단을 사람이 하듯 쓰는 도우미. 줄의 이름을 누르면 상세 창이 열리고, 나머지 할 일은 그 줄의 ⋯ 안에 있다.
// 그룹·출입·티켓 필터는 「필터」 버튼이 여는 가운데 창(#roster-filters) 안의 단일 선택 칩(네이티브 radio)이다.
const exactly = (text) => new RegExp(`^${String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const pageOf = (scope) => (typeof scope.page === 'function' ? scope.page() : scope);

/** 명단에서 그 사람의 상세를 여는 버튼. 휴대폰 카드에는 상태와 연락처도 함께 들어 있어 이름 글자로 찾는다. */
function personButton(scope, name) {
  return scope.locator('button[data-roster-detail]').filter({ has: pageOf(scope).locator('strong', { hasText: exactly(name) }) }).first();
}
/** 그 사람의 상세 창(「참가자 상세 · 이름」). */
function personSheet(page, name) { return page.getByRole('dialog', { name: `참가자 상세 · ${name}`, exact: true }); }
async function openPerson(page, name) {
  await personButton(page, name).click();
  const sheet = personSheet(page, name);
  await sheet.waitFor();
  return sheet;
}

function rosterFilterGroup(page, kind) {
  return page.locator(`#roster-filters [role="radiogroup"][aria-labelledby="roster-filter-${kind}"]`);
}
// value는 필터 값 그대로다(''=전체, NOT_ENTERED·INSIDE·LEFT·REVIEW, 'review', 그룹 이름).
function rosterFilterRadio(page, kind, value) {
  return rosterFilterGroup(page, kind).locator(`input[type="radio"][value="${String(value).replace(/["\\]/g, '\\$&')}"]`);
}
async function openRosterFilters(page) {
  const card = page.locator('#roster-filters');
  if (!await card.isVisible()) await page.locator('#roster-filter-toggle').click();
  await card.waitFor({ state: 'visible' });
}
async function closeRosterFilters(page) {
  const card = page.locator('#roster-filters');
  if (await card.isVisible()) await page.locator('#roster-filter-done').click();
  await card.waitFor({ state: 'detached' });
}
// 창이 닫혀 있어도 읽을 수 있다: 건 필터는 주소에 남는다. 건 것이 없으면 ''이다.
async function rosterFilterValue(page, kind) {
  const checked = rosterFilterGroup(page, kind).locator('input[type="radio"]:checked');
  if (await checked.count()) return checked.first().getAttribute('value');
  return new URL(page.url()).searchParams.get(kind) ?? '';
}
// 창을 열고 칩을 누른다(radio는 칩 글자 밑에 있어 글자를 누른다). 기본은 「N명 보기」로 닫는다.
async function chooseRosterFilter(page, kind, value, { keepOpen = false } = {}) {
  await openRosterFilters(page);
  const radio = rosterFilterRadio(page, kind, value);
  // The native radio covers its whole chip, so it is what a finger presses.
  await radio.check();
  await page.waitForFunction((input) => input.checked, await radio.elementHandle());
  if (!keepOpen) await closeRosterFilters(page);
}

// 「필터」 버튼의 접근 이름(「필터 1 걸림: 티켓 확인 필요」)과 화면에 보이는 숫자.
async function rosterFilterPillName(page) {
  return (await page.locator('#roster-filter-toggle').evaluate((el) => el.textContent)).replace(/\s+/g, ' ').trim();
}
async function rosterFilterBadge(page) {
  const badge = page.locator('#roster-filter-toggle [class*="filterCount"]');
  return (await badge.count()) ? badge.first().evaluate((el) => el.firstChild.textContent) : null;
}

/** 명단의 ⋯(「명단 더 보기」)에서 하나를 고른다: 엑셀 내보내기, CSV 내보내기, 휴대폰에서는 명단 가져오기. */
async function rosterMenu(page, name) {
  await page.getByRole('button', { name: '명단 더 보기', exact: true }).click();
  await page.getByRole('menuitem', typeof name === 'string' ? { name, exact: true } : { name }).click();
}

module.exports = {
  personButton, personSheet, openPerson, rosterMenu,
  rosterFilterPillName, rosterFilterBadge, rosterFilterGroup, rosterFilterRadio, openRosterFilters, closeRosterFilters, rosterFilterValue, chooseRosterFilter,
};
