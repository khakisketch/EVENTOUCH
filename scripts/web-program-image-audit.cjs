'use strict';

// 일정마다 이미지(2026-12-17) 감사: 실제 API·실제 빌드·실제 브라우저.
//   콘솔 일정 편집에서 이미지를 올리고(미리보기·설명 필수) 초안 저장 → 게시 검토 → 게시하면
//   참가자 「프로그램」 화면(390px)에 그 일정의 이미지가 보이고,
//   타임테이블 독립 스크린(1920x1080, 1080x1920)에는 지금 진행 중인 일정의 이미지가 보이며,
//   그 일정이 끝나는 시각에 새로고침 없이 다음 일정의 이미지로 바뀐다(서버가 nextEdgeAt에 SSE로 밀어 준다).
//   행사 전체 타임테이블 이미지는 스크린에서 쓰지 않고, 참가자 프로그램 화면에는 그대로 남는다.
//   이미지를 제거하고 게시하면 참가자 화면에서 사라지고 그 파일은 더 이상 공개로 열리지 않는다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { settlePublished, contentTab } = require('./ui-journey-helpers.cjs');

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT = { width: 1080, height: 1920 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pad = (value) => String(value).padStart(2, '0');

// 한국 시각(+09:00)의 날짜와 분(0~1439). 서버가 일정 시각을 한국 시각으로 재기 때문에 같은 기준으로 만든다.
function koreaClock(ms) {
  const shifted = new Date(ms + 9 * 3600000);
  return { date: `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`, minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(), seconds: shifted.getUTCSeconds() };
}
const hhmm = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

async function main() {
  if (!process.env.EVENTOUCH_CAPTURE_ROOT) throw new Error('Set a private EVENTOUCH_CAPTURE_ROOT');
  const out = prepareCaptureDir(path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'program-image'));
  process.env.TMPDIR = ensureRunTmpDir(out);
  const f = await startAuditFixture();
  let browser;
  const checks = [];
  const check = (name, ok) => { checks.push([name, Boolean(ok)]); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };
  try {
    browser = await launchBrowser();
    const commands = `/api/events/${f.eventId}/commands`;
    const run = async (command, payload, expectStatus = null) => {
      const response = await f.helpers.requestJson(f.harness.baseUrl, commands, { cookie: f.manager.cookie, method: 'POST', body: { commandId: crypto.randomUUID(), command, payload } });
      if (expectStatus !== null) assert.equal(response.status, expectStatus, `${command}: ${response.status} ${JSON.stringify(response.json)}`);
      else assert.ok(response.status >= 200 && response.status < 300, `${command}: ${response.status} ${JSON.stringify(response.json)}`);
      return response.json;
    };
    const workspace = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload;
    // 눈으로 구별되도록 색을 가진 합성 PNG(단색 회색 시험 그림은 화면에서 빈 칸처럼 보인다).
    const zlib = require('node:zlib');
    const png = (width, height, [red, green, blue] = [40, 90, 200]) => {
      const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
      const crc = (buffer) => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([length, body, sum]); };
      const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
      const stride = width * 3 + 1;
      const pixels = Buffer.alloc(stride * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const band = Math.floor(y / (height / 5)) % 2 === 0;
        const at = y * stride + 1 + x * 3;
        pixels[at] = band ? red : 255 - Math.round((x / width) * 90);
        pixels[at + 1] = band ? green + Math.round((x / width) * 100) : 255 - Math.round((y / height) * 120);
        pixels[at + 2] = band ? blue : 235;
      }
      return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
    };
    const publicFile = (fileId) => fetch(`${f.harness.baseUrl}/api/public/events/${f.slug}/files/${fileId}`);
    const uploadApi = async (name, bytes) => {
      const response = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/files?name=${name}&commandId=${crypto.randomUUID()}`, { method: 'POST', headers: { cookie: f.manager.cookie, 'content-type': 'image/png' }, body: bytes });
      assert.equal(response.status, 201);
      return (await response.json()).file;
    };

    await run('event.features', { features: ['screen'] });
    // 지금(한국 시각) 진행 중인 일정 A와 A가 끝나는 순간 시작하는 일정 B. A의 끝은 곧 오는 분 경계(15초 이상 뒤)다.
    const clock = koreaClock(Date.now());
    let endMinute = clock.minutes + 1;
    if (clock.seconds > 40) endMinute += 1;
    if (endMinute < 12 || endMinute > 22 * 60) throw new Error('run this audit away from midnight (Korea time): the sessions must fit in one day');
    const titleA = '이미지가 붙은 아주 긴 이름의 개회식과 기조연설 프로그램 안내';
    const titleB = '이어지는 분과 토론';

    // 이벤트 전체 타임테이블 이미지: 참가자 프로그램 화면에는 남고 스크린에는 쓰이지 않는다.
    const tableFile = await uploadApi('timetable.png', png(640, 400, [60, 160, 90]));
    await run('timetable.save', { timetable: { image: { fileId: tableFile.fileId }, alt: '행사장 층별 시간표' }, expected: { fileId: '', alt: '' } });
    const imageB = await uploadApi('session-b.png', png(360, 220, [220, 110, 30]));
    await run('program.save', {
      title: titleB, date: clock.date, start: hhmm(endMinute), end: hhmm(endMinute + 45), place: '분과실', description: '', published: true,
      image: { fileId: imageB.fileId, alt: '분과 토론 좌석 배치' },
    });

    // ── 1. 콘솔: 일정 A를 UI로 만들고 이미지를 올린다 ──
    const operatorContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    await operatorContext.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    const operator = await operatorContext.newPage();
    operator.setDefaultTimeout(20000);
    const errors = [];
    operator.on('pageerror', (error) => errors.push(error.message));
    await operator.goto(`${f.baseUrl}/console/events/${f.eventId}/content#content-program`, { waitUntil: 'networkidle' });
    await contentTab(operator, '일정').click();
    await operator.getByRole('button', { name: '일정 추가', exact: true }).click();
    await operator.locator('#content-program-title').fill(titleA);
    await operator.locator('#content-program-date').fill(clock.date);
    await operator.locator('#content-program-start').fill(hhmm(clock.minutes - 10));
    await operator.locator('#content-program-end').fill(hhmm(endMinute));
    await operator.locator('#content-program-place').fill('대강당');
    await operator.getByText('더 적기', { exact: false }).click();
    check('the picker is labelled with the file rules', await operator.getByText('일정 이미지 (JPG·PNG, 500KB 미만)').isVisible());
    // 규칙을 어기는 파일은 올리기 전에 막힌다.
    await operator.locator('#content-program-image').setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
    check('a non-image file is refused with a plain message', await operator.getByText('JPG 또는 PNG 중 500KB 미만 파일을 선택하세요.').isVisible());
    await operator.locator('#content-program-image').setInputFiles({ name: 'opening.png', mimeType: 'image/png', buffer: png(480, 300) });
    await operator.locator('#content-program-image-alt').waitFor();
    check('the chosen image shows a preview with a description field', await operator.locator('figure img').first().isVisible());
    // 설명 없이는 저장되지 않는다.
    await operator.getByRole('button', { name: '초안 저장', exact: true }).click();
    await operator.getByText('이미지에 대한 설명을 입력하세요.').waitFor();
    check('saving without a description is refused and focuses the field', await operator.evaluate(() => document.activeElement?.id === 'content-program-image-alt'));
    const altA = '개회식 무대와 좌석 배치도';
    await operator.locator('#content-program-image-alt').fill(altA);
    await operator.locator('#content-program-image').evaluate((node) => node.scrollIntoView({ block: 'start' }));
    await operator.screenshot({ path: path.join(out, 'console-editor-1440.png') });
    await operator.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
    const dialog = operator.getByRole('dialog');
    await dialog.getByRole('heading', { name: '일정 게시 검토', exact: true }).waitFor();
    check('the review lists the image change', (await dialog.innerText()).includes('일정 이미지'));
    await operator.screenshot({ path: path.join(out, 'console-review-1440.png') });
    await dialog.getByRole('button', { name: '게시하기', exact: true }).click();
    await settlePublished(operator);
    const stored = (await workspace()).program.find((item) => item.title === titleA);
    check('the image is stored on the session with its description and type/size', stored && stored.image && stored.image.alt === altA && stored.image.type === 'image/png' && stored.image.size < 500000);
    check('the live copy equals the published draft', stored && stored.published === true && stored.image.fileId === stored.draft.image.fileId);
    const publicProgram = (await f.helpers.requestJson(f.harness.baseUrl, `/api/public/events/${f.slug}`)).json.workspace.program;
    const publicA = publicProgram.find((item) => item.title === titleA);
    check('the public projection carries only the file id and description', publicA && JSON.stringify(publicA.image) === JSON.stringify({ fileId: stored.image.fileId, alt: altA }));
    check('the published image is served publicly', (await publicFile(stored.image.fileId)).status === 200);

    // 모바일 콘솔에서도 편집 칸이 넘치지 않는다.
    await operator.setViewportSize({ width: 390, height: 844 });
    await operator.locator('#content-program-image').evaluate((node) => node.scrollIntoView({ block: 'start' }));
    await operator.screenshot({ path: path.join(out, 'console-editor-390.png') });
    check('the console editor does not overflow at 390px', !(await operator.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    await operator.setViewportSize({ width: 1440, height: 900 });

    // ── 2. 참가자 프로그램 화면(390px) ──
    const attendee = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    const phone = await attendee.newPage();
    phone.setDefaultTimeout(20000);
    const phoneErrors = [];
    phone.on('pageerror', (error) => phoneErrors.push(error.message));
    await phone.goto(`${f.baseUrl}/event/${f.slug}/program`, { waitUntil: 'networkidle' });
    await phone.getByRole('heading', { name: '프로그램', exact: true }).waitFor();
    const images = phone.locator('img[class*="sessionImage"]');
    check('both sessions show their image on the program page', await images.count() === 2);
    await phone.waitForFunction(() => [...document.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0));
    check('the image descriptions are the alt text', (await images.evaluateAll((nodes) => nodes.map((node) => node.alt))).sort().join('|') === [altA, '분과 토론 좌석 배치'].sort().join('|'));
    check('the event timetable image stays on this page', await phone.locator('img[alt="행사장 층별 시간표"]').isVisible());
    check('no horizontal overflow at 390px', !(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
    check('each session image link is at least 44px tall', (await phone.locator('a[class*="sessionImageLink"]').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height))).every((height) => height >= 44));
    check('the long title is not split letter by letter', await phone.evaluate((title) => {
      const el = [...document.querySelectorAll('span')].find((node) => node.textContent === title);
      return Boolean(el) && el.getBoundingClientRect().width > 80 && getComputedStyle(el).wordBreak === 'keep-all';
    }, titleA));
    await phone.screenshot({ path: path.join(out, 'attendee-program-390.png'), fullPage: true });

    // ── 3. 타임테이블 독립 스크린: 지금 진행 중인 일정 A의 이미지 → A가 끝나면 B의 이미지 ──
    const screen = (await run('screen.create', { name: '로비 타임테이블', content: { kind: 'timetable' } }, 201));
    const viewerContext = await browser.newContext({ viewport: LANDSCAPE, locale: 'ko-KR', timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' });
    const viewer = await viewerContext.newPage();
    viewer.setDefaultTimeout(20000);
    const viewerErrors = [];
    const fileLoads = [];
    viewer.on('pageerror', (error) => viewerErrors.push(error.message));
    viewer.on('response', (response) => { const url = new URL(response.url()); if (url.pathname.includes('/files/')) fileLoads.push(url.pathname.split('/').pop()); });
    const streamUp = viewer.waitForResponse((response) => response.url().endsWith('/stream') && response.status() === 200, { timeout: 30000 });
    await viewer.goto(`${f.baseUrl}/display/${screen.access.token}`);
    await streamUp;
    const sceneImg = viewer.locator('[data-scene="timetable"] img');
    await sceneImg.waitFor();
    await viewer.waitForFunction(() => { const img = document.querySelector('[data-scene="timetable"] img'); return Boolean(img && img.complete && img.naturalWidth > 0); });
    const liveAtStart = Date.now();
    const endAt = Date.parse(`${clock.date}T${hhmm(endMinute)}:00+09:00`);
    if (liveAtStart < endAt - 3000) {
      check('the screen shows the live session image (A)', (await sceneImg.getAttribute('alt')) === altA);
      check('the live session title is the caption', (await viewer.locator('[data-scene="timetable"] figcaption').innerText()) === titleA);
    } else {
      console.log('note: the first session already ended before the page loaded; skipping the live-A checks');
    }
    check('the event timetable image is never requested by the screen', !fileLoads.includes(tableFile.fileId));
    await viewer.evaluate(() => { window.__noReload = 'same-document'; });
    await viewer.setViewportSize(LANDSCAPE);
    await sleep(400);
    await viewer.screenshot({ path: path.join(out, 'screen-live-A-landscape.png') });
    check('landscape: the image sits beside the list and nothing overflows', await viewer.evaluate(() => {
      const img = document.querySelector('[data-scene="timetable"] img');
      const list = document.querySelector('[data-scene="timetable"] ul');
      if (!img || !list) return false;
      const a = img.getBoundingClientRect();
      const b = list.getBoundingClientRect();
      return a.left >= b.right - 1 && a.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1;
    }));
    await viewer.setViewportSize(PORTRAIT);
    await sleep(400);
    await viewer.screenshot({ path: path.join(out, 'screen-live-A-portrait.png') });
    check('portrait: the image sits above the list inside the screen', await viewer.evaluate(() => {
      const img = document.querySelector('[data-scene="timetable"] img');
      const list = document.querySelector('[data-scene="timetable"] ul');
      if (!img || !list) return false;
      const a = img.getBoundingClientRect();
      const b = list.getBoundingClientRect();
      return a.bottom <= b.top + 1 && a.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth + 1;
    }));
    await viewer.setViewportSize(LANDSCAPE);

    // A가 끝나는 순간(서버 시계)을 기다린다. 화면은 새로고침 없이 B의 이미지로 바뀐다.
    if (liveAtStart < endAt - 3000) {
      await viewer.waitForFunction((alt) => document.querySelector('[data-scene="timetable"] img')?.alt === alt, '분과 토론 좌석 배치', { timeout: Math.max(5000, endAt - Date.now() + 20000) });
      const switchedAt = Date.now();
      check('the image switched to the next session within 20s of the boundary (SSE push)', switchedAt - endAt < 20000 && switchedAt >= endAt - 2000);
      check('the switch happened in the same document (no reload)', (await viewer.evaluate(() => window.__noReload)) === 'same-document');
      check('the caption follows the new session', (await viewer.locator('[data-scene="timetable"] figcaption').innerText()) === titleB);
      await sleep(500);
      await viewer.screenshot({ path: path.join(out, 'screen-live-B-landscape.png') });
    }

    // 일정이 모두 지나가고 이미지 있는 일정이 없으면 그림 없이 목록이 가득 찬다(서버 계산: B 종료 뒤). 여기서는 B 이미지를 제거해 확인한다.
    // ── 4. 콘솔에서 이미지 제거 → 게시 ──
    await operator.locator('#content-panel li').filter({ hasText: titleA }).last().getByRole('button').first().click().catch(async () => {
      await operator.getByRole('button', { name: /일정 목록으로/ }).click();
      await operator.locator('#content-panel li').filter({ hasText: titleA }).last().getByRole('button').first().click();
    });
    await operator.locator('#content-program-title').waitFor();
    await operator.getByRole('button', { name: '이미지 제거', exact: true }).click();
    check('removing hides the preview in the editor', await operator.locator('#content-program-image-alt').count() === 0);
    await operator.getByRole('button', { name: '변경 사항 검토', exact: true }).click();
    await operator.getByRole('dialog').getByRole('heading', { name: '일정 게시 검토', exact: true }).waitFor();
    await operator.getByRole('dialog').getByRole('button', { name: '게시하기', exact: true }).click();
    await settlePublished(operator);
    const afterRemoval = (await workspace()).program.find((item) => item.title === titleA);
    check('the saved session no longer has an image', afterRemoval.image == null && afterRemoval.draft.image == null);
    check('the removed file is no longer served publicly', (await publicFile(stored.image.fileId)).status === 404);
    await phone.reload({ waitUntil: 'networkidle' });
    check('the program page now shows only the other session image', await phone.locator('img[class*="sessionImage"]').count() === 1);
    await phone.screenshot({ path: path.join(out, 'attendee-program-after-removal-390.png'), fullPage: true });

    // 스크린에 이미지 있는 일정이 B 하나뿐이면 그대로, B도 지우면 목록이 가득 찬다.
    await run('program.save', { id: (await workspace()).program.find((item) => item.title === titleB).id, title: titleB, date: clock.date, start: hhmm(endMinute), end: hhmm(endMinute + 45), place: '분과실', description: '', published: true, image: null });
    // 일정 이미지가 하나도 없으면 행사 전체 타임테이블 이미지가 대신 나온다(옛 행사가 화면 그림을 잃지 않게).
    await viewer.waitForFunction((alt) => document.querySelector('[data-scene="timetable"] img')?.alt === alt, '행사장 층별 시간표', { timeout: 15000 });
    check('with no session image the event timetable image is the fallback (pushed, no reload)', (await viewer.evaluate(() => window.__noReload)) === 'same-document');
    check('the fallback figure is the event timetable file', (await viewer.locator('[data-scene="timetable"] img').getAttribute('src')).endsWith(`/files/${tableFile.fileId}`));
    await viewer.screenshot({ path: path.join(out, 'screen-fallback-landscape.png') });
    // 둘 다 없으면 그림 없이 목록이 전체 너비를 쓴다.
    await run('timetable.save', { timetable: null, expected: { fileId: tableFile.fileId, alt: '행사장 층별 시간표' } });
    await viewer.waitForFunction(() => !document.querySelector('[data-scene="timetable"] img'), null, { timeout: 15000 });
    check('with no image at all the screen shows the list alone (pushed, no reload)', (await viewer.evaluate(() => window.__noReload)) === 'same-document');
    const fullWidth = await viewer.evaluate(() => { const list = document.querySelector('[data-scene="timetable"] ul'); return list ? list.getBoundingClientRect().width / innerWidth : 0; });
    check('the list takes the full width without an image', fullWidth > 0.6);
    await viewer.screenshot({ path: path.join(out, 'screen-no-image-landscape.png') });
    await viewer.setViewportSize(PORTRAIT);
    await sleep(400);
    await viewer.screenshot({ path: path.join(out, 'screen-no-image-portrait.png') });

    // 콘솔 타임테이블 블록의 안내 한 줄(1440·390).
    await operator.getByRole('button', { name: /일정 목록으로/ }).click().catch(() => {});
    await operator.locator('#content-timetable-file').waitFor();
    check('the timetable block explains that session images replace it on the screen', await operator.getByText('일정에 이미지를 넣으면 스크린에는 일정 이미지가 대신 나옵니다.').isVisible());
    await operator.locator('#content-timetable-file').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await operator.screenshot({ path: path.join(out, 'console-timetable-help-1440.png') });
    await operator.setViewportSize({ width: 390, height: 844 });
    await operator.locator('#content-timetable-file').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await operator.screenshot({ path: path.join(out, 'console-timetable-help-390.png') });
    check('no page errors on any surface', errors.length === 0 && phoneErrors.length === 0 && viewerErrors.length === 0);
    if (errors.length || phoneErrors.length || viewerErrors.length) console.log(JSON.stringify({ errors, phoneErrors, viewerErrors }));
  } finally {
    try { await browser?.close(); } finally { await f.close(); }
  }
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length) { console.error('FAILED:', failed.map(([name]) => name)); process.exitCode = 1; return; }
  console.log('PASS: a session image is uploaded in the console, shows on the attendee program page and on the timetable screen, switches at the session boundary over SSE, and disappears when removed');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
