'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../apps/web/app/staff');
const read = (file) => fs.readFileSync(path.join(web, file), 'utf8');

// desk-counts.ts has no imports: strip the types and run it as a module body.
function loadDeskCounts() {
  const source = read('desk-counts.ts')
    .replace(/export type CountedParticipant = [^\n]*\n/u, '')
    .replace('export function deskCounts(participants: readonly CountedParticipant[]): { inside: number; everIn: number; approved: number }', 'function deskCounts(participants)')
    ;
  return new Function(`${source}\nreturn deskCounts;`)();
}

test('desk counts: one definition of inside, ever-in and approved', () => {
  const deskCounts = loadDeskCounts();
  const people = [
    { status: 'APPROVED', inside: true, everIn: true },
    { status: 'APPROVED', inside: false, everIn: true },
    { status: 'APPROVED', inside: false, everIn: false },
    { status: 'APPROVED', inside: null, everIn: null },
    { status: 'PENDING', inside: true, everIn: true },
    { status: 'CANCELLED', inside: true, everIn: true },
  ];
  assert.deepEqual(deskCounts(people), { inside: 1, everIn: 2, approved: 4 });
  assert.deepEqual(deskCounts([]), { inside: 0, everIn: 0, approved: 0 });
});

test('the side header, the console line and the recent panel all read desk-counts, not the waiting-list poll', () => {
  const work = read('StaffEventWork.tsx');
  assert.match(work, /const counted = deskCounts\(deskParticipants\)/);
  assert.match(work, /const insideNow = activeScope\.participantsAvailable \? counted\.inside/);
  assert.match(work, /<strong>\{insideCount\}<\/strong>/);
  assert.doesNotMatch(work, /<strong>\{arrivals\.view\.entered\}<\/strong>/);
  assert.match(work, /inside: activeScope\.participantsAvailable \? counted\.inside : null/);
  // The side card already has the header number: its panel carries no second 현재 입장.
  assert.match(read('DeskRecentPanel.tsx'), /bare \? null : <p><strong>\{count\(counts\.inside\)\}/);
});

test('the recent panel sits below the scanner screen, outside its flex column', () => {
  const work = read('StaffEventWork.tsx');
  const closing = work.slice(work.lastIndexOf('{/* Below the scanner'));
  assert.match(closing, /deskBelow/);
});
