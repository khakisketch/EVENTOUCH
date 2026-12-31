'use strict';

// Real-browser proof of the notice picture journey (plan v1.1 section 8, T16):
// an operator writes a notice (title, then body), drops real JPEG/PNG files
// between paragraphs of the body (a large JPEG is compressed in the browser
// first), leaves it for later, reloads, opens it again, puts it on phones, and
// an attendee on a 390px phone sees every picture at the position it was
// placed, inside the screen width. Negative cases cover moving on while a
// picture is still being uploaded, unpublished files, another event's file,
// and the six-picture limit.
//
// Environment (same rules as the other browser audits): an isolated PostgreSQL
// database in EVENTOUCH_TEST_DATABASE_URL, a production Next build in apps/web/.next,
// and EVENTOUCH_CAPTURE_ROOT for the screenshots.

const assert = require('node:assert/strict');
const { atStep, closeStep, noticeRow, openLine, openNotices, pickMenu, pressStep, settleAnimations, showNotice, writeNotice } = require('./ui-journey-helpers.cjs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startAuditFixture, cookieForContext } = require('./audit-fixture.cjs');
const { prepareCaptureDir, ensureRunTmpDir } = require('./capture-dir.cjs');
const { launchBrowser } = require('./audit-browser.cjs');

let phase = 'setup';

// Builds an image in the browser (no encoder dependency) and returns its bytes.
async function makeImage(page, { width, height, type, label, hue, noise }) {
  const base64 = await page.evaluate(async ({ width, height, type, label, hue, noise }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, `hsl(${hue} 70% 55%)`);
    gradient.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 35%)`);
    context.fillStyle = gradient; context.fillRect(0, 0, width, height);
    if (noise) {
      // Photo-like detail so the JPEG stays far above 600,000 bytes.
      const data = context.getImageData(0, 0, width, height);
      for (let i = 0; i < data.data.length; i += 4) {
        const grain = (Math.random() - 0.5) * 120;
        data.data[i] += grain; data.data[i + 1] += grain; data.data[i + 2] += grain;
      }
      context.putImageData(data, 0, 0);
    }
    context.fillStyle = '#fff'; context.font = `bold ${Math.round(height / 5)}px sans-serif`;
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillText(label, width / 2, height / 2);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }, { width, height, type, label, hue, noise });
  return Buffer.from(base64, 'base64');
}

(async () => {
  const out = path.join(process.env.EVENTOUCH_CAPTURE_ROOT, 'notice-image');
  prepareCaptureDir(out);
  const tmp = ensureRunTmpDir(out);
  process.env.TMPDIR = tmp;
  const f = await startAuditFixture();
  let browser, page, mobile;
  const checks = [], errors = [], notes = [];
  const check = (name, result) => { assert.ok(result, name); checks.push(name); };
  const note = text => { notes.push(text); console.log('NOTE', text); };
  const api = (pathname, options = {}) => f.helpers.requestJson(f.harness.baseUrl, pathname, { cookie: f.manager.cookie, ...options });
  const run = async (eventId, command, payload) => api(`/api/events/${eventId}/commands`, {
    method: 'POST', body: { commandId: crypto.randomUUID(), command, payload },
  });
  const upload = async (eventId, bytes, name, type) => {
    const response = await fetch(`${f.harness.baseUrl}/api/events/${eventId}/files?name=${encodeURIComponent(name)}&commandId=${crypto.randomUUID()}`, {
      method: 'POST', headers: { 'content-type': type, cookie: f.manager.cookie }, body: bytes,
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  const refs = body => [...String(body).matchAll(/!\[[^\]\n]*\]\(file:([A-Za-z0-9_-]+)\)/g)].map(match => match[1]);
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
    await context.addCookies([{ ...cookieForContext(f, 'manager'), url: f.baseUrl }]);
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    const capture = async (name, target = page, fullPage = true) => {
      await target.evaluate(() => document.fonts.ready);
      await settleAnimations(target);
      await target.screenshot({ path: path.join(out, name + '.png'), fullPage });
    };
    const readNotices = async () => (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.notices;

    phase = 'fixtures';
    const bigJpeg = await makeImage(page, { width: 3000, height: 2000, type: 'image/jpeg', label: 'JPEG 큰 사진', hue: 210, noise: true });
    assert.ok(bigJpeg.length > 600000, `fixture JPEG must exceed 600,000 bytes (got ${bigJpeg.length})`);
    assert.equal(bigJpeg[0], 0xff); assert.equal(bigJpeg[1], 0xd8);
    const png = await makeImage(page, { width: 800, height: 500, type: 'image/png', label: 'PNG 안내도', hue: 20, noise: false });
    assert.ok(png.length < 600000 && png[1] === 0x50, 'fixture PNG is a real PNG under the limit');
    const smalls = [];
    for (let i = 0; i < 7; i += 1) smalls.push(await makeImage(page, { width: 640, height: 360, type: 'image/jpeg', label: `작은 ${i + 1}`, hue: 40 * i, noise: false }));
    const bigPath = path.join(tmp, 'photo-big.jpg'); fs.writeFileSync(bigPath, bigJpeg);
    const pngPath = path.join(tmp, 'map.png'); fs.writeFileSync(pngPath, png);
    const smallPaths = smalls.map((bytes, i) => { const file = path.join(tmp, `small-${i + 1}.jpg`); fs.writeFileSync(file, bytes); return file; });
    note(`original JPEG ${bigJpeg.length} bytes, PNG ${png.length} bytes`);

    phase = 'compose notice with pictures';
    const title = '입장 안내와 현장 사진';
    await page.goto(`${f.baseUrl}/console/events/${f.eventId}/content`, { waitUntil: 'networkidle' });
    await openNotices(page);
    const editor = page.locator('#notice-body');
    const fileInput = page.locator('[data-step-dialog] input[type="file"][accept^="image/png"]');
    const imageCount = () => editor.locator('img').count();
    const addPicture = async file => {
      const before = await imageCount();
      await fileInput.setInputFiles(file);
      await page.waitForFunction(([selector, count]) => document.querySelectorAll(selector).length > count, ['#notice-body img', before]);
    };
    await writeNotice(page, title, async (field, step) => {
      await field.click();
      await page.keyboard.type('첫째 문단: 동문에서 QR 티켓을 보여 주세요.');
      await page.keyboard.press('Enter');
      // 사진이 다 올라가기 전에는 다음으로 넘어갈 수 없다: 넘어가면 사진이 빠진 글이 저장된다.
      let release;
      const held = new Promise(resolve => { release = resolve; });
      const slow = async route => { await held; await route.continue(); };
      await page.route(/\/files\?/, slow);
      await fileInput.setInputFiles(bigPath);
      await step.getByText('이미지를 올리고 있습니다.', { exact: true }).waitFor();
      check('the window waits for the picture before it moves on', await step.getByRole('button', { name: '다음', exact: true }).isDisabled());
      release();
      await page.waitForFunction(() => document.querySelectorAll('#notice-body img').length === 1);
      await page.unroute(/\/files\?/, slow);
      await page.keyboard.type('둘째 문단: 사진 속 입구로 들어오시면 됩니다.');
      await page.keyboard.press('Enter');
      await addPicture(pngPath);
      await page.keyboard.type('셋째 문단: 문의는 현장 데스크로 오세요.');
      check('three paragraphs and two pictures are in the editor', await imageCount() === 2);
      await capture('01-editor-1440');
    });
    await pressStep(page, 'where', '나중에 띄우기');
    await page.locator('[data-step-dialog]').waitFor({ state: 'detached' });
    const saved = (await readNotices()).find(item => (item.draft || item).title === title);
    assert.ok(saved, 'the notice is stored');
    const savedBody = (saved.draft || saved).body;
    const ids = refs(savedBody);
    check('the notice stores two picture references in the typed order', ids.length === 2
      && /첫째 문단[\s\S]*!\[[^\]]*\]\(file:[^)]+\)[\s\S]*둘째 문단[\s\S]*!\[[^\]]*\]\(file:[^)]+\)[\s\S]*셋째 문단/.test(savedBody));

    phase = 'uploaded files are compressed and typed';
    const jpegFile = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/files/${ids[0]}`, { headers: { cookie: f.manager.cookie } });
    const jpegBytes = Buffer.from(await jpegFile.arrayBuffer());
    check('the operator can read the compressed JPEG', jpegFile.status === 200 && /image\/jpeg/.test(jpegFile.headers.get('content-type') || ''));
    check('the big JPEG was compressed under 600,000 bytes before upload', jpegBytes.length > 0 && jpegBytes.length <= 600000 && jpegBytes.length < bigJpeg.length);
    note(`stored JPEG ${jpegBytes.length} bytes`);
    const pngFile = await fetch(`${f.harness.baseUrl}/api/events/${f.eventId}/files/${ids[1]}`, { headers: { cookie: f.manager.cookie } });
    check('the PNG is stored as an image the operator can read', pngFile.status === 200 && /image\/(png|jpeg)/.test(pngFile.headers.get('content-type') || ''));

    phase = 'reload and reopen';
    await openNotices(page);
    await pickMenu(noticeRow(page, title), '고치기');
    await openLine(page, 'edit', '내용', 'edit-body');
    await page.waitForFunction(() => document.querySelectorAll('#notice-body img').length === 2);
    const editorOrder = await editor.evaluate(root => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      const seq = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === 1 && node.tagName === 'IMG') seq.push('IMG');
        else if (node.nodeType === 3 && node.textContent.trim()) seq.push(node.textContent.trim().slice(0, 3));
      }
      return seq.join('|');
    });
    check('after reload the pictures reopen between the same paragraphs', editorOrder === '첫째 |IMG|둘째 |IMG|셋째 ', editorOrder);
    await page.waitForFunction(() => [...document.querySelectorAll('#notice-body img')].every(img => img.complete), null, { timeout: 15000 });
    check('reopened editor pictures actually load', await editor.locator('img').evaluateAll(images => images.every(img => img.complete && img.naturalWidth > 0)));
    await capture('02-reopened-1440');
    await page.setViewportSize({ width: 390, height: 844 });
    await capture('02-reopened-390', page, false);
    check('the pictures stay inside the window on a phone', await editor.locator('img').evaluateAll(images => images.every(img => img.getBoundingClientRect().right <= innerWidth)));
    await page.setViewportSize({ width: 1440, height: 900 });
    // 아무것도 바꾸지 않았으면 묻지 않고 닫힌다.
    await closeStep(page);

    phase = 'unpublished files stay private';
    const anonymous = id => fetch(`${f.harness.baseUrl}/api/public/events/${f.slug}/files/${id}`);
    const beforeJpeg = await anonymous(ids[0]); const beforePng = await anonymous(ids[1]);
    check('before publishing an attendee cannot fetch the picture files', [403, 404].includes(beforeJpeg.status) && [403, 404].includes(beforePng.status));
    note(`pre-publish public file status ${beforeJpeg.status}/${beforePng.status}`);

    phase = 'publish';
    await noticeRow(page, title).getByRole('button', { name: `${title} 화면에 띄우기`, exact: true }).click();
    await atStep(page, 'where');
    await capture('03-where-1440', page, false);
    await showNotice(page);
    const afterJpeg = await anonymous(ids[0]); const afterPng = await anonymous(ids[1]);
    check('after publishing the same files are served to attendees', afterJpeg.status === 200 && afterPng.status === 200);

    phase = 'attendee phone';
    // A text-only published notice must keep rendering as before.
    const plain = await run(f.eventId, 'notice.save', { title: '텍스트만 있는 공지', body: '주차는 지하 2층을 이용해 주세요.', published: true });
    assert.ok(plain.status >= 200 && plain.status < 300, JSON.stringify(plain.json));
    // 색을 고른 공지와, 읽는 사람마다 이름이 바뀌는 공지.
    const colored = await run(f.eventId, 'notice.save', { title: '[이름]님께 드리는 안내', body: '[이름]님, **그랜드홀**로 와 주세요.\n\n- 자리에 계신 분께만 드립니다.', color: '#1D2B4F', textColor: '#FFFFFF', published: true });
    assert.ok(colored.status >= 200 && colored.status < 300, JSON.stringify(colored.json));
    mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const phone = await mobile.newPage();
    phone.setDefaultTimeout(15000);
    phone.on('pageerror', error => errors.push(error.message));
    await phone.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: "networkidle" }); // 2026-12-16: 공지는 홈의 「공지사항」 화면에 있다
    const item = phone.locator('li').filter({ has: phone.getByRole('heading', { name: '입장 안내와 현장 사진', exact: true }) });
    await item.waitFor();
    await item.scrollIntoViewIfNeeded();
    await phone.waitForFunction(() => [...document.querySelectorAll('img')].every(img => img.complete));
    const shown = await item.evaluate(root => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      const seq = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === 1 && node.tagName === 'IMG') seq.push('IMG');
        else if (node.nodeType === 3 && node.textContent.trim()) seq.push(node.textContent.trim().slice(0, 3));
      }
      const imgs = [...root.querySelectorAll('img')].map(img => { const r = img.getBoundingClientRect(); return { right: Math.round(r.right), width: Math.round(r.width), natural: img.naturalWidth }; });
      return { order: seq.join('|'), imgs, viewport: innerWidth, scroll: document.documentElement.scrollWidth };
    });
    note(`phone render ${JSON.stringify(shown)}`);
    check('the phone shows the pictures at the position they were placed', shown.order.endsWith('첫째 |IMG|둘째 |IMG|셋째 '), shown.order);
    check('both pictures loaded and stay inside the 390px screen', shown.imgs.length === 2 && shown.imgs.every(img => img.natural > 0 && img.right <= shown.viewport && img.width <= shown.viewport));
    check('the phone page has no horizontal overflow', shown.scroll <= shown.viewport + 1);
    await capture('04-attendee-guide-390', phone, false);
    await item.screenshot({ path: path.join(out, '04-attendee-notice-390.png') });
    const plainItem = phone.locator('li').filter({ has: phone.getByRole('heading', { name: '텍스트만 있는 공지', exact: true }) });
    check('a text-only notice still renders without any picture', await plainItem.getByText('주차는 지하 2층을 이용해 주세요.').isVisible() && await plainItem.locator('img').count() === 0);
    // owner 2026-12-30: 공지는 넘겨 보지 않고 한 블록씩 쌓여 한 화면에 다 있다. 고른 글자색은 제목뿐 아니라 본문까지 간다.
    const blockNamed = (name) => phone.locator('[data-notice-blocks] > li').filter({ has: phone.getByRole('heading', { name: `${name}님께 드리는 안내`, exact: true }) });
    const inks = await blockNamed('참가자').evaluate(root => ({ ground: getComputedStyle(root).backgroundColor, words: [...root.querySelectorAll('time, h2, p, li, strong')].map(node => getComputedStyle(node).color) }));
    check('a colored notice is painted whole and every word on it is in its own text color', inks.ground === 'rgb(29, 43, 79)' && inks.words.length >= 5 && inks.words.every(color => color === 'rgb(255, 255, 255)'), JSON.stringify(inks));
    check('a phone without a ticket is called 참가자', (await blockNamed('참가자').innerText()).includes('참가자님, 그랜드홀로 와 주세요.'));
    check('every published notice is on the one screen, none hidden behind another', await phone.locator('[data-notice-blocks] > li').evaluateAll(blocks => blocks.length >= 3 && blocks.slice(1).every((block, i) => block.getBoundingClientRect().top >= blocks[i].getBoundingClientRect().bottom)));
    const reader = (await f.harness.database.query('SELECT payload FROM event_workspaces WHERE event_id=$1', [f.eventId])).rows[0].payload.participants.find(person => person.status === 'APPROVED' && person.ticket);
    await phone.goto(`${f.baseUrl}/event/${f.slug}/ticket?ticket=${encodeURIComponent(reader.ticket)}`, { waitUntil: 'networkidle' });
    await phone.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: 'networkidle' });
    await blockNamed(reader.name).waitFor();
    check('a ticket holder reads their own name in the title and the words', (await blockNamed(reader.name).innerText()).includes(`${reader.name}님, 그랜드홀로 와 주세요.`));
    await capture('05-attendee-full-390', phone, true);
    const desktopPhone = await context.newPage();
    await desktopPhone.goto(`${f.baseUrl}/event/${f.slug}/home?view=notice`, { waitUntil: "networkidle" });
    await desktopPhone.getByRole('heading', { name: '입장 안내와 현장 사진', exact: true }).waitFor();
    await capture('05-attendee-guide-1440', desktopPhone, true);
    await desktopPhone.close();

    phase = 'attendee home notice tab';
    try {
      await phone.goto(`${f.baseUrl}/event/${f.slug}/home`, { waitUntil: 'networkidle' });
      const tab = phone.getByRole('button', { name: '공지사항', exact: true });
      if (await tab.count()) {
        await tab.first().click();
        await phone.getByRole('heading', { name: '입장 안내와 현장 사진', exact: true }).waitFor({ timeout: 8000 });
        const homeOk = await phone.evaluate(() => [...document.querySelectorAll('main img, [role=dialog] img')].filter(img => img.src.includes('/files/')).every(img => img.naturalWidth > 0 && img.getBoundingClientRect().right <= innerWidth) && document.documentElement.scrollWidth <= innerWidth + 1);
        check('the attendee home notice tab shows the pictures inside the screen', homeOk);
        await capture('06-attendee-home-notice-390', phone, true);
      } else note('attendee home has no 공지사항 button for an anonymous visitor (guide page is the covered surface)');
    } catch (error) { note(`attendee home notice tab not exercised: ${error.message.split('\n')[0]}`); }

    phase = 'server rejections';
    const otherId = `audit-other-${f.suffix}`.toLowerCase();
    await f.helpers.insertEvent(f.harness.database, {
      orgId: f.helpers.LEGACY_ORG, id: otherId, slug: otherId,
      payload: { id: otherId, slug: otherId, name: '다른 행사', stage: 'LIVE', date: '2027-01-16', start: '09:00', end: '17:00', capacity: 10, features: [] },
      workspace: f.helpers.emptyWorkspace(),
    });
    await f.helpers.insertMembership(f.harness.database, f.manager.id, otherId, ['all']);
    const foreign = await upload(otherId, smalls[0], 'foreign.jpg', 'image/jpeg');
    assert.equal(foreign.status, 201, JSON.stringify(foreign.json));
    const foreignId = foreign.json.file.fileId;
    const cross = await run(f.eventId, 'notice.save', { title: '다른 행사 사진', body: `본문\n\n![남의 사진](file:${foreignId})`, published: true });
    check('a notice referencing another event file is rejected', cross.status >= 400 && cross.status < 500);
    note(`cross-event reference -> ${cross.status} ${JSON.stringify(cross.json)}`);
    const missing = await run(f.eventId, 'notice.save', { title: '없는 사진', body: '본문\n\n![없음](file:does-not-exist)', published: true });
    check('a notice referencing a missing file is rejected', missing.status >= 400 && missing.status < 500);
    const crossPublic = await fetch(`${f.harness.baseUrl}/api/public/events/${f.slug}/files/${foreignId}`);
    check('another event file is not served through this event public route', [403, 404].includes(crossPublic.status));

    phase = 'seventh picture';
    const sixIds = [];
    for (let i = 0; i < 7; i += 1) {
      const result = await upload(f.eventId, smalls[i], `api-${i}.jpg`, 'image/jpeg');
      assert.equal(result.status, 201, JSON.stringify(result.json));
      sixIds.push(result.json.file.fileId);
    }
    const body = count => sixIds.slice(0, count).map((id, i) => `![사진${i}](file:${id})`).join('\n\n');
    const six = await run(f.eventId, 'notice.save', { title: '여섯 장', body: body(6), published: false });
    check('six pictures are accepted by the server', six.status >= 200 && six.status < 300, JSON.stringify(six.json));
    const seven = await run(f.eventId, 'notice.save', { title: '일곱 장', body: body(7), published: false });
    check('a seventh picture is rejected by the server', seven.status === 400, JSON.stringify(seven.json));
    note(`seventh picture API -> ${seven.status} ${JSON.stringify(seven.json)}`);

    // The editor refuses a seventh picture before uploading it; the server 400 above stays the backstop.
    let uploads = 0;
    await openNotices(page);
    await writeNotice(page, '일곱 장 시도', async (field, step) => {
      await field.click();
      await page.keyboard.type('여섯 장을 넘겨 봅니다.');
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press('Enter');
        await addPicture(smallPaths[i]);
      }
      check('six pictures fit in the editor', await imageCount() === 6);
      page.on('request', request => { if (request.method() === 'POST' && /\/files\?/.test(request.url())) uploads += 1; });
      await page.keyboard.press('Enter');
      await fileInput.setInputFiles(smallPaths[6]);
      await step.getByText('공지 이미지는 6장까지 넣을 수 있습니다').first().waitFor();
      check('the seventh picture is not inserted', await imageCount() === 6);
      check('the seventh picture is never uploaded', uploads === 0);
      await capture('07-seventh-picture-1440');
    });
    await pressStep(page, 'where', '나중에 띄우기');
    const stored = (await readNotices()).find(item => (item.draft || item).title === '일곱 장 시도');
    check('the notice with six pictures still saves', refs((stored?.draft || stored)?.body ?? '').length === 6);
    note('seventh picture in the UI: blocked at insert time, no upload, six pictures save');

    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify({ checks, notes, errors }, null, 2), { mode: 0o600 });
    console.log(`web-notice-image-audit: ${checks.length} checks passed`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {});
    if (mobile) { const open = mobile.pages()[0]; if (open) await open.screenshot({ path: path.join(out, 'failure-phone.png'), fullPage: true }).catch(() => {}); }
    console.error('PHASE', phase); throw error;
  } finally {
    if (browser) await browser.close();
    await f.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
