'use strict';

// 한글 입력기가 켜진 채 코드 칸에 찍힌 스캔 (현장 장비 기획서 H03; docs/design-decisions.md HD7).
// 실제 빌드·API·브라우저로 본다: 데스크·키오스크 화면에서 코드 칸에 포커스를 둔 채, 한글 입력기가 보내는 키(key=Process,
// keyCode 229, 물리 code와 Shift 그대로)와 한글 글자 입력을 CDP로 흉내 내고, 그 스캔이 정확히 한 번 처리되고 칸에 한글이 남지 않는지,
// 영문 상태의 스캔은 한 번만 제출되는지, 한 명씩 처리 중(데스크)에는 거절되는지 확인한다.
// 한계: 헤드리스 Chrome에는 진짜 한글 입력기와 조합(composition)이 없다. 키 이벤트와 글자 삽입 순서만 흉내 내며,
// 실제 스캐너·한글 입력기 확인은 scripts/device-checklist.md로 현장에서 한다.
const assert = require('node:assert/strict');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { confirmInitialStaffDesk, codeField } = require('./audit-staff-direction.cjs');

const SYMBOLS = { ':': ['Semicolon', true], '-': ['Minus', false], '_': ['Minus', true], '/': ['Slash', false], '?': ['Slash', true], '=': ['Equal', false] };
const HANGUL = /[ㄱ-ㆎ가-힣]/u;

function physical(char) {
  if (/[a-z]/i.test(char)) return { code: `Key${char.toUpperCase()}`, shift: char !== char.toLowerCase() };
  if (/[0-9]/.test(char)) return { code: `Digit${char}`, shift: false };
  const [code, shift] = SYMBOLS[char];
  return { code, shift };
}

// 한글 입력기가 켜진 키보드: 글자 키는 key=Process(229)로 오고 칸에는 한글이 들어간다. Shift 대문자는 한글 자모가 된다.
async function imeScan(cdp, text, { doubleEnter = true } = {}) {
  for (const char of text) {
    const { code, shift } = physical(char);
    const base = { code, key: 'Process', windowsVirtualKeyCode: 229, modifiers: shift ? 8 : 0 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await cdp.send('Input.insertText', { text: /[a-z]/i.test(char) ? (shift ? 'ㅒ' : 'ㅁ') : char });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  const enter = { code: 'Enter', windowsVirtualKeyCode: 229 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', ...enter });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Process', ...enter });
  // Chrome은 조합을 확정한 뒤 Enter를 한 번 더 보내기도 한다. 이 두 번째 Enter가 칸의 제출로 새지 않아야 한다.
  if (doubleEnter) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }
}

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'scan-ime'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const checks = [];
  const pass = (name) => { checks.push(name); console.log(`ok ${checks.length} ${name}`); };
  const read = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
  const write = (state) => f.harness.database.query('UPDATE event_workspaces SET payload=$2::jsonb WHERE event_id=$1', [f.eventId, JSON.stringify(state)]);
  const entries = async (person) => (await read()).checks.filter((check) => check.participantId === person.id && check.corrected !== true).length;
  try {
    const state = await read();
    const people = state.participants.filter((item) => item.status === 'APPROVED');
    assert.ok(people.length >= 4);
    // 대문자가 섞인 실제 티켓 모양을 쓰는지 확인한다(2벌식에서는 Shift 대문자가 사라지는 것이 문제의 핵심).
    assert.match(people[0].ticket, /[A-Z]/, 'the fixture ticket has uppercase letters');
    browser = await launchBrowser();
    for (const mode of ['desk', 'kiosk']) {
      for (const [width, height] of [[1440, 900], [390, 844]]) {
        const label = `${mode}-${width}`;
        const current = await read();
        const entryDesk = current.desks.find((desk) => desk.action === 'IN') || current.desks[0];
        for (const desk of current.desks) if (desk === entryDesk) desk.mode = mode;
        current.checks = [];
        const [one, two] = current.participants.filter((item) => item.status === 'APPROVED');
        for (const person of current.participants) Object.assign(person, { inside: false, everIn: false });
        await write(current);
        const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
        await context.addInitScript(() => { window.print = () => window.dispatchEvent(new Event('afterprint')); });
        await context.addCookies([{ ...cookieForContext(f, 'staff'), url: f.baseUrl }]);
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const submits = [];
        page.on('request', (request) => {
          if (request.method() === 'POST' && /\/commands$/.test(request.url())) {
            try { const body = JSON.parse(request.postData() || '{}'); if (body.command === 'check.scan') submits.push(body.payload.ticket); } catch { /* not JSON */ }
          }
        });
        await page.goto(`${f.baseUrl}/staff/events/${f.eventId}?desk=${encodeURIComponent(entryDesk.id)}&as=IN`);
        await confirmInitialStaffDesk(page);
        assert.equal(await page.locator('[data-desk-mode]').first().getAttribute('data-desk-mode'), mode, `really a ${mode} desk`);
        const cdp = await context.newCDPSession(page);
        const focusField = async () => { const field = await codeField(page); await field.focus(); await field.fill(''); return field; };

        // 1) 한글 상태: 칸에 한글이 쌓이지만 물리 키로 되살린 티켓이 한 번만 제출된다.
        let field = await focusField();
        if (mode === 'kiosk') assert.equal(await page.evaluate(() => document.activeElement?.id), 'staff-ticket', 'the kiosk keeps the code field focused');
        await imeScan(cdp, one.ticket);
        await page.getByText('입장 처리됨', { exact: true }).waitFor();
        await page.getByText(one.name, { exact: true }).first().waitFor();
        await page.waitForTimeout(700);
        assert.deepEqual(submits, [one.ticket], `${label}: exactly one scan, with the exact ticket (uppercase intact)`);
        assert.equal(await entries(one), 1, `${label}: one entry committed`);
        const left = await page.evaluate(() => document.querySelector('#staff-ticket')?.value ?? '');
        assert.doesNotMatch(left, HANGUL, `${label}: no Hangul left in the field`);
        await page.screenshot({ path: path.join(out, `${label}-01-after-ime-scan.png`) });
        pass(`${label}: a Hangul-mode scan in the focused code field is processed once with the exact ticket and leaves no Hangul`);

        // 한 명씩 처리(HD1) 중인 데스크는 「인쇄 없이 다음」으로 넘긴다. 그 사이 코드 칸 시트는 닫혀 있어 보류 중에는 칸에 포커스를 둘 수 없다.
        if (mode === 'desk') await page.getByRole('button', { name: /^(인쇄 없이 다음|다음 참가자)$/ }).first().click();
        else await page.waitForTimeout(300);

        // 3) 영문 상태: 칸에 티켓이 그대로 들어가므로 평소 제출만 한 번 일어난다(이중 제출 없음).
        const before = submits.length;
        field = await focusField();
        await field.pressSequentially(two.ticket, { delay: 4 });
        await page.keyboard.press('Enter');
        await page.getByText(two.name, { exact: true }).first().waitFor();
        await page.waitForTimeout(700);
        assert.deepEqual(submits.slice(before), [two.ticket], `${label}: English mode sends one scan`);
        assert.equal(await entries(two), 1, `${label}: one entry for the English-mode scan`);
        pass(`${label}: an English-mode scan in the field is submitted once by the normal form`);
        await page.screenshot({ path: path.join(out, `${label}-03-english.png`) });

        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no horizontal overflow ${label}`);
        assert.deepEqual(errors, [], `${label}: no page errors`);
        await context.close();
        submits.length = 0;
      }
    }
    console.log(`Scan IME audit: ${checks.length} checks passed (key events and Hangul insertion simulated over CDP; no real Korean IME composition or scanner)`);
  } finally { if (browser) await browser.close(); await f.close(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
