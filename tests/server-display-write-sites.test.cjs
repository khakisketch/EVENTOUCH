"use strict";
// V3.3 U7 (결정 V34): 서버에서 `workspace.display`를 쓰는 곳과 `display.set`을 부르는 곳을 센다. 새 쓰기 길이 생기면
// 게시·저장이 지정 송출을 덮어쓸 수 있으므로, 늘릴 때는 이 시험과 server-display-publication-separation을 함께 고친다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const SERVER = path.join(__dirname, "..", "server");
function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sources(full) : entry.name.endsWith(".js") ? [full] : [];
  });
}
const scan = (pattern) => [...new Set(sources(SERVER).flatMap((file) => fs.readFileSync(file, "utf8").split("\n").flatMap((line) =>
  pattern.test(line) && !line.trim().startsWith("//") ? [path.relative(SERVER, file).split(path.sep).join("/")] : [])))];

test("only three server sites assign workspace.display: normalizing, display.set, and a notice that is no longer shown to participants", () => {
  assert.deepEqual(scan(/\.display\s*=[^=]/u).sort(), ["commands/engagement.js", "notice-display.js", "state.js"]);
});

test("only two places ask for a screen change besides display.set itself: the showOnScreen opt-ins", () => {
  // quiz answer reveal (engagement.js) and draw program run (attendee-experience.js); both guard on `showOnScreen === true`.
  assert.deepEqual(scan(/command: 'display\.set'/u).sort(), ["commands/attendee-experience.js", "commands/engagement.js"]);
  assert.deepEqual(scan(/showOnScreen === true/u).sort(), ["commands/attendee-experience.js", "commands/engagement.js"]);
  const engagement = fs.readFileSync(path.join(SERVER, "commands", "engagement.js"), "utf8");
  const preparation = fs.readFileSync(path.join(SERVER, "commands", "preparation.js"), "utf8");
  const publication = fs.readFileSync(path.join(SERVER, "content-publication.js"), "utf8");
  const dropped = fs.readFileSync(path.join(SERVER, "notice-display.js"), "utf8");
  // A notice leaves the screens in three places only: deleted, saved unpublished, unpublished (owner 2026-12-28).
  assert.equal((preparation.match(/dropNotice\(ctx\.workspace, /gu) || []).length, 2);
  assert.match(preparation, /if \(saved\.published !== true\) dropNotice\(ctx\.workspace, id, ctx\.now\);/u);
  assert.equal((publication.match(/dropNotice\(ctx\.workspace, /gu) || []).length, 1);
  assert.match(publication, /if \(kind === 'notice' && !input\.published\) dropNotice/u);
  assert.match(dropped, /const mask = workspace\.display\.hidden === true \? \{ hidden: true \} : \{\};/u, "and it keeps the mask");
  assert.match(engagement, /ctx\.workspace\.display = display;/u);
  // The publish, save and branding commands never write it themselves.
  assert.doesNotMatch(preparation, /workspace\.display/u);
});
