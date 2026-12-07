const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'apps', 'web', 'app');
const read = (...parts) => fs.readFileSync(path.join(app, ...parts), 'utf8');
const eventPage = read('event', '[slug]', 'page.tsx');
const register = read('event', '[slug]', 'register', 'RegisterForm.tsx');
const registerCss = read('event', '[slug]', 'register', 'register.module.css');
const engage = read('event', '[slug]', 'engage', 'EngageClient.tsx');
const ticketCss = read('event', '[slug]', 'ticket', 'ticket.module.css');
const landingCss = read('landing.module.css');

test('U5b: the guide puts date, place and the one signup entry before the sections, with no second primary in the header', () => {
  const summary = eventPage.indexOf('<section className={styles.summary}');
  const sections = eventPage.indexOf('<div className={styles.sections}>');
  assert.ok(summary > 0 && sections > summary, 'summary (with the signup card) renders before the sections');
  assert.equal((eventPage.match(/<section className=\{styles\.summary\}/g) ?? []).length, 1);
  // The header keeps only the ticket link; the open-signup link is not repeated there.
  assert.doesNotMatch(eventPage, /className=\{styles\.guideEntry\} href=\{`\$\{guideHref\}\/register`\}/u);
  assert.match(eventPage, /className=\{`button button-primary \$\{styles\.primaryAction\}`\}|button button-primary \$\{styles\.primaryAction\}/u);
});

test('U5c: the consent notice is kept whole in a capped, keyboard-scrollable box; the required checkbox and progress line stay', () => {
  assert.match(register, /<div className=\{styles\.consentText\} role="region" aria-label="정보 수집 안내 전문" tabIndex=\{0\}>\s*<p className="preserve-lines">\{consentText\}<\/p>/u);
  assert.match(register, /id="consent"[\s\S]*?required/u);
  assert.match(register, /필수 항목 \$\{pendingSteps\.length\}개 남음/u);
  assert.match(registerCss, /\.consentText \{[^}]*max-height:\s*11rem;[^}]*overflow-y:\s*auto/su);
  assert.match(registerCss, /\.page :global\(\[data-bottom-action\]\) \{[^}]*background:\s*var\(--ev-ground[^}]*border-top:/su, 'the submit bar is a solid strip, not a fade over the sheet');
});

test('U6/U9: engage kind tabs carry the edge cue and the summary names the kinds it counts', () => {
  assert.match(engage, /useScrollEdgeCue\(ref\)/u);
  assert.match(engage, /<div className="scroll-edge-frame">\s*<nav ref=\{ref\} className=\{`scroll-edge-cue \$\{styles\.typeTabs\}`\} data-edge=\{edge \|\| undefined\} aria-label="참여 종류">/u);
  assert.doesNotMatch(engage, /투표·퀴즈·만족도/u);
  assert.match(engage, /const progressKinds = typeOrder\.filter\(\(type\) => answerable\.some\(\(module\) => module\.type === type\)\)\.map\(typeLabel\)\.join\("·"\)/u);
  assert.match(engage, /\$\{progressKinds\} \$\{progressTotal\}개 중 \$\{progressDone\}개를 마쳤습니다\./u);
});

test('U10: the ticket footer note clears the fixed bar, and the phone landing scene ends above the inquiry bar', () => {
  assert.match(ticketCss, /\.pass > \.ticketRecovery \{[^}]*padding:[^;]*var\(--s8\)[^;]*var\(--s6\)[^;]*safe-area-inset-bottom/su);
  assert.match(landingCss, /\.heroScene \{ --k: 0\.6; height: 448px; \}/u);
  assert.match(landingCss, /\.mobileCta \{[^}]*position: fixed;/su, 'the inquiry bar stays fixed and reachable on the first screen');
});
