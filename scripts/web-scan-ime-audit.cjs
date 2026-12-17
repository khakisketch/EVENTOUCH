'use strict';

// 한글 입력기가 켜진 채 코드 칸에 찍힌 스캔 (현장 장비 기획서 H03; docs/design-decisions.md HD7).
// 실제 빌드·API·브라우저로 본다: 데스크·키오스크 화면에서 티켓 코드 칸과 이름 검색에 포커스를 둔 채, 한글 입력기가 보내는 키
// (key=Process, keyCode 229, 물리 code와 Shift 그대로)와 한글 글자 입력을 CDP로 흉내 내고, 그 스캔이 정확히 한 번 처리되는지,
// Enter 순간 칸에는 실제로 한글이 쌓여 있었는지(이 점검이 가짜 초록불이 되지 않게), 처리 뒤 화면의 어떤 입력칸에도 한글이 없는지,
// 데스크에서는 포커스가 주 동작 버튼(네임택 인쇄)으로 옮겨 가는지, 영문 상태 스캔은 한 번만 제출되는지, 사람 속도의 입력은 가로채지 않는지 확인한다.
// 한계: 헤드리스 Chrome에는 진짜 한글 입력기와 조합(composition)이 없다. 키 이벤트와 글자 삽입 순서만 흉내 낸다.
// 한 명씩 처리 중(HD3)에는 코드 시트가 닫히고 「코드 입력」·「명단 찾기」가 막혀 칸에 포커스를 둘 수 없어서, 보류 중 거절은 web-desk-hold-audit와
// tests/web-staff-desk-hold.test.cjs(소스)로 본다. 경품 확인 칸(#reward-lookup-ticket)은 퇴장 데스크·경품 준비가 필요해 이 감사에 없다(소스 시험만).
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

// 키를 기다리지 않고 한꺼번에 보내 스캐너처럼 빽빽한 버스트로 만든다(순서는 CDP가 지킨다). gap을 주면 사람 속도로 하나씩 보낸다.
async function burst(cdp, commands, gap = 0) {
  if (gap) { for (const [method, params] of commands) { await cdp.send(method, params); await new Promise((resolve) => setTimeout(resolve, gap)); } return; }
  await Promise.all(commands.map(([method, params]) => cdp.send(method, params)));
}

// 한글 입력기가 켜진 키보드: 글자 키는 key=Process(229)로 오고 칸에는 한글이 들어간다. Shift 대문자는 한글 자모가 된다.
async function imeScan(cdp, text, { doubleEnter = true, gap = 0, enter = true } = {}) {
  await cdp.send('Runtime.evaluate', { expression: 'window.__enterValues = []' });
  const commands = [];
  for (const char of text) {
    const { code, shift } = physical(char);
    const base = { code, key: 'Process', windowsVirtualKeyCode: 229, modifiers: shift ? 8 : 0 };
    commands.push(['Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base }]);
    commands.push(['Input.insertText', { text: /[a-z]/i.test(char) ? (shift ? 'ㅒ' : 'ㅁ') : char }]);
    commands.push(['Input.dispatchKeyEvent', { type: 'keyUp', ...base }]);
  }
  const enterKey = { code: 'Enter', windowsVirtualKeyCode: 229 };
  if (enter) {
    commands.push(['Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', ...enterKey }]);
    commands.push(['Input.dispatchKeyEvent', { type: 'keyUp', key: 'Process', ...enterKey }]);
  }
  // Chrome은 조합을 확정한 뒤 Enter를 한 번 더 보내기도 한다. 이 두 번째 Enter가 칸의 제출로 새지 않아야 한다.
  if (enter && doubleEnter) {
    commands.push(['Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }]);
    commands.push(['Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }]);
  }
  await burst(cdp, commands, gap);
}

// 영문 입력기: 글자가 그대로 칸에 들어가고 Enter가 칸의 제출을 누른다.
async function englishScan(cdp, text) {
  await cdp.send('Runtime.evaluate', { expression: 'window.__enterValues = []' });
  const commands = [];
  for (const char of text) {
    const { code, shift } = physical(char);
    commands.push(['Input.dispatchKeyEvent', { type: 'keyDown', key: char, code, text: char, windowsVirtualKeyCode: char.toUpperCase().charCodeAt(0), modifiers: shift ? 8 : 0 }]);
    commands.push(['Input.dispatchKeyEvent', { type: 'keyUp', key: char, code, windowsVirtualKeyCode: char.toUpperCase().charCodeAt(0), modifiers: shift ? 8 : 0 }]);
  }
  commands.push(['Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }]);
  commands.push(['Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }]);
  await burst(cdp, commands);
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
        const [one, two, three, four, five, six, seven] = current.participants.filter((item) => item.status === 'APPROVED');
        for (const person of current.participants) Object.assign(person, { inside: false, everIn: false });
        await write(current);
        const context = await browser.newContext({ viewport: { width, height }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
        await context.addInitScript(() => {
          window.print = () => window.dispatchEvent(new Event('afterprint'));
          // Enter가 눌리는 순간 입력칸의 값을 기록한다(화면의 스캔 처리기보다 먼저 등록되어 먼저 본다).
          window.__enterValues = [];
          window.addEventListener('keydown', (event) => {
            if (event.code === 'Enter' && event.target instanceof HTMLInputElement) window.__enterValues.push({ id: event.target.id, value: event.target.value });
          }, true);
        });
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
        const hangulInputs = () => page.evaluate((source) => [...document.querySelectorAll('input, textarea')].filter((node) => new RegExp(source, 'u').test(node.value)).map((node) => node.id || node.name), HANGUL.source);
        const firstEnter = (id) => page.evaluate((fieldId) => window.__enterValues.find((entry) => entry.id === fieldId)?.value ?? null, id);
        const openRoster = async () => {
          await page.getByRole('button', { name: '명단 찾기', exact: true }).click();
          const search = page.locator('#staff-manual-search');
          await search.waitFor();
          await search.focus();
          return search;
        };
        const release = async () => {
          if (mode === 'desk') await page.getByRole('button', { name: /^(인쇄 없이 다음|다음 참가자)$/ }).first().click();
          else await page.waitForTimeout(300);
        };
        const processedOnce = async (person, before, why) => {
          await page.getByText(person.name, { exact: true }).first().waitFor();
          await page.waitForTimeout(700);
          assert.deepEqual(submits.slice(before), [person.ticket], `${label}: ${why}: exactly one scan with the exact ticket`);
          assert.equal(await entries(person), 1, `${label}: ${why}: one entry committed`);
          assert.deepEqual(await hangulInputs(), [], `${label}: ${why}: no Hangul left in any visible input`);
        };

        // 1) 한글 상태, 티켓 칸: 첫 Enter 순간 칸에는 한글이 쌓여 있지만 물리 키로 되살린 티켓이 한 번만 제출된다.
        // 키오스크의 코드 칸 자동 포커스는 칸이 이미 그려져 있을 때만 일어나므로(시트가 닫혀 있으면 칸이 없다) 여기서는 칸을 직접 열어 포커스한다.
        const field = await codeField(page);
        await field.focus();
        await field.fill('');
        await imeScan(cdp, one.ticket);
        await page.getByText('입장 처리됨', { exact: true }).waitFor();
        assert.match(await firstEnter('staff-ticket'), HANGUL, `${label}: the simulated IME really left Hangul in the field when Enter arrived`);
        await processedOnce(one, 0, 'IME scan in the code field');
        if (mode === 'desk') {
          // 영문 상태와 똑같이 결과 뒤 포커스가 주 동작 버튼으로 옮겨 가야 한다(칸이 사라져도 몸통에 떨어지지 않는다).
          await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '네임택 인쇄');
        }
        await page.screenshot({ path: path.join(out, `${label}-01-after-ime-scan.png`) });
        pass(`${label}: a Hangul-mode scan in the code field (Hangul really present at Enter) is processed once, exact ticket, no Hangul left${mode === 'desk' ? ', focus on 네임택 인쇄' : ''}`);
        await release();

        // 2) 영문 상태, 티켓 칸: 칸의 값이 코드와 같으므로 평소 제출만 한 번 일어난다(이중 제출 없음).
        let before = submits.length;
        const english = await codeField(page);
        await english.focus();
        await english.fill('');
        await englishScan(cdp, two.ticket);
        await processedOnce(two, before, 'English scan in the code field');
        await release();
        pass(`${label}: an English-mode scan in the code field is submitted once by the normal form`);

        // 키오스크 화면에는 「명단 찾기」가 없어 이름 검색 점검은 데스크 화면에서만 한다.
        if (mode === 'desk') {
          // 3) 이름 검색, 영문 상태: 티켓이 검색어로 남지 않고 한 번 처리된다.
          before = submits.length;
          let search = await openRoster();
          await englishScan(cdp, three.ticket);
          await processedOnce(three, before, 'English scan in the name search');
          await page.screenshot({ path: path.join(out, `${label}-02-after-search-scan.png`) });
          await release();
          search = await openRoster();
          assert.equal(await search.inputValue(), '', `${label}: the name search is empty after a scan`);
          await page.screenshot({ path: path.join(out, `${label}-03-search-empty.png`) });
          await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).first().click().catch(() => {});
          pass(`${label}: a scan typed into the name search is processed once and the search box ends empty`);

          // 4) 이름 검색, 한글 상태.
          before = submits.length;
          search = await openRoster();
          await imeScan(cdp, four.ticket);
          assert.match(await firstEnter('staff-manual-search'), HANGUL, `${label}: Hangul was in the search box at Enter`);
          await processedOnce(four, before, 'IME scan in the name search');
          await release();
          search = await openRoster();
          assert.equal(await search.inputValue(), '', `${label}: the name search is empty after an IME scan`);
          await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).first().click().catch(() => {});
          pass(`${label}: a Hangul-mode scan in the name search is processed once and the search box ends empty`);

        }

        // 4b) 한글 이름을 치다 말고(Enter·Backspace 없이) 한참 뒤 같은 칸에서 스캔: 앞선 사람 입력은 이미 오래전이라 막지 않는다.
        //     (이름 검색 칸은 stale을 아예 보지 않고, 코드 칸은 2초 넘게 지난 글자를 무시한다.) 실제로는 1분 뒤여도 같은 규칙이다.
        if (mode === 'desk') {
          before = submits.length;
          const roster = await openRoster();
          await imeScan(cdp, 'hongGil', { gap: 120, enter: false });
          assert.match(await roster.inputValue(), HANGUL, `${label}: a Korean name is in the search box`);
          await page.waitForTimeout(2600);
          await imeScan(cdp, six.ticket);
          assert.match(await firstEnter('staff-manual-search'), HANGUL);
          await processedOnce(six, before, 'IME scan in the name search after a Korean name was typed');
          await release();
          pass(`${label}: a scan in the name search after a typed Korean name is processed once and leaves nothing`);
        }
        before = submits.length;
        const typed = await codeField(page);
        await typed.focus();
        await typed.fill('');
        await imeScan(cdp, 'hongGil', { gap: 120, enter: false });
        await page.waitForTimeout(2600);
        await imeScan(cdp, seven.ticket);
        assert.match(await firstEnter('staff-ticket'), HANGUL);
        await processedOnce(seven, before, 'IME scan in the code field after half-typed Korean text');
        await release();
        pass(`${label}: a scan in the code field a few seconds after half-typed Korean text is processed once (stale expires)`);

        // 5) 사람 속도(키 사이 100ms)의 한글 입력은 가로채지 않는다: 칸에 한글이 그대로 남고 이 티켓은 전송되지 않는다.
        before = submits.length;
        const slow = await codeField(page);
        await slow.focus();
        await slow.fill('');
        await imeScan(cdp, five.ticket, { gap: 100, doubleEnter: false });
        await page.waitForTimeout(800);
        assert.ok(!submits.slice(before).includes(five.ticket), `${label}: a slow burst is never rebuilt into the ticket`);
        assert.equal(await entries(five), 0, `${label}: nobody was admitted by slow typing`);
        pass(`${label}: slow, human-speed typing is left alone (not intercepted)`);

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
