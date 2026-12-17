'use strict';

// Attendee design system, screen application (2026-11-20): which look an event
// gets. a1 (white ground, the event color as the accent) is for a white ground;
// a2 (the page's own ground color, white cards on it) switches on by itself for
// any ground that is not white. An untouched page stores the product default
// sky blue, so existing events keep their customer sky ground as a2; white or
// near-white is a white ground to the eye, so it is a1. W74 limits home
// styling to the landing and existing ticket views; informational screens use a1.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const WEB = path.join(__dirname, '..', 'apps/web');
const webRequire = createRequire(path.join(WEB, 'package.json'));
const ts = webRequire('typescript');

function load(file, shims = {}) {
  const source = fs.readFileSync(path.join(WEB, file), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(out, { module, exports: module.exports, require: (id) => (id in shims ? shims[id] : webRequire(id)) }, { filename: file });
  return module.exports;
}

const home = load('lib/attendee-home.ts');
const palette = load('lib/event-palette.ts', { './attendee-home': home });
// Reopened 2026-11-20: attendeeLook lives in lib so the console previews wear the same look.
const { attendeeLook, homeLook } = load('lib/attendee-look.ts', {
  './attendee-home': home,
  './event-palette': palette,
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const style = (backgroundColor) => ({ ...plain(home.DEFAULT_HOME_STYLE), backgroundColor });

test('an untouched page keeps its customer sky ground as a2 (the audit pins that ground)', () => {
  const sky = plain(home.DEFAULT_HOME_STYLE).backgroundColor;
  assert.equal(sky, '#B9DEF0');
  assert.deepEqual(plain(attendeeLook(home.DEFAULT_HOME_STYLE, null)), { mode: 'a2', color: sky, ground: sky });
  assert.equal(attendeeLook(undefined, null).mode, 'a2', 'no style at all reads as the default');
});

test('the published 강조색 is the accent in both modes', () => {
  assert.equal(attendeeLook(style('#FFFFFF'), '#2b62ee').color, '#2B62EE');
  assert.equal(attendeeLook(home.DEFAULT_HOME_STYLE, '#2b62ee').color, '#2B62EE');
  assert.equal(attendeeLook(style('#14161C'), '#9AA7FF').color, '#9AA7FF');
  assert.equal(attendeeLook(style('#FFFFFF'), 'not a color').color, '#EA552E', 'an invalid accent falls back to the brand');
});

test('a chosen ground color turns a2 on and becomes the ground', () => {
  for (const ground of ['#2B62EE', '#FFD43B', '#14161C', '#1F8A5B', '#F3E3D3']) {
    const look = attendeeLook(style(ground), '#E76D26');
    assert.equal(look.mode, 'a2', `${ground} is a2`);
    assert.equal(look.ground, ground);
  }
});

test('white and near-white grounds stay a1', () => {
  for (const ground of ['#FFFFFF', '#FDFDFD', '#FAFAFA']) {
    assert.deepEqual(plain(attendeeLook(style(ground), '#E76D26')), { mode: 'a1', color: '#E76D26', ground: null }, `${ground} is a1`);
  }
});

test('without a published accent the chosen ground is the event color', () => {
  assert.deepEqual(plain(attendeeLook(style('#2B62EE'), null)), { mode: 'a2', color: '#2B62EE', ground: '#2B62EE' });
});

test('home and ticket views retain their event ground; informational views use the white attendee surface', () => {
  const app = path.join(WEB, 'app/event/[slug]');
  const sourceOf = (file) => fs.readFileSync(path.join(app, file), 'utf8');
  // Reopened 2026-12-16 (AC7, AD8): the home (and the ticket and application it opens in place) derive their look
  // through homeLook — an operator-chosen ground is still attendeeLook's a2, only the untouched sky default turns
  // the home white. The standalone ticket screens keep attendeeLook.
  for (const [file, derive] of [['home/HomeShell.tsx', /homeLook\(/u], ['home/AttendeeHomeLanding.tsx', /homeLook\(/u], ['ticket/page.tsx', /attendeeLook\(/u], ['ticket/recover/page.tsx', /attendeeLook\(/u]]) {
    const source = sourceOf(file);
    assert.match(source, /<AttendeeSurface\b|surface\(/u, `${file} renders an AttendeeSurface`);
    assert.match(source, derive, `${file} derives the home or ticket look`);
  }
  for (const file of ['page.tsx', 'register/page.tsx', 'engage/EngageClient.tsx']) {
    const source = sourceOf(file);
    assert.match(source, /<AttendeeSurface\b[^>]*\bcolor=\{[^}]*accent/u, `${file} retains event accent`);
    assert.doesNotMatch(source, /attendeeLook\(|homeLook\(|<EventBanner\b|<HomeHero\b/u, `${file} does not inherit the home ground or banner`);
  }
  assert.match(sourceOf('home/HomeShell.tsx'), /const homeDesign = activeTab === null \|\| activeTab === "qr" \|\| activeTab === "application"/u);
  assert.match(sourceOf('home/HomeShell.tsx'), /homeDesign \? homeLook\(state\.homeStyle, state\.accent\) : \{ color: state\.accent, mode: "a1" as const, ground: null \}/u);
  // An operator's ground is kept on the home exactly as attendeeLook draws it; the untouched default is white (a1) with the accent.
  for (const ground of ['#2B62EE', '#FFD43B', '#14161C', '#FFFFFF']) {
    assert.deepEqual(plain(homeLook(style(ground), '#E76D26')), plain(attendeeLook(style(ground), '#E76D26')), `${ground} keeps its look on the home`);
  }
  assert.deepEqual(plain(homeLook(home.DEFAULT_HOME_STYLE, '#2b62ee')), { mode: 'a1', color: '#2B62EE', ground: null });
  assert.deepEqual(plain(homeLook(undefined, null)), { mode: 'a1', color: '#EA552E', ground: null });
  assert.match(sourceOf('ui/AttendeeSurface.tsx'), /mode = "a1"/u);
});
