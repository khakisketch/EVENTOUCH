// Visual-hierarchy pass over console content / team / reports / directory.
// Source contracts only: spacing, badge rhythm, danger tone, identity split,
// subgroup separation, numeric alignment, quiet countdown. Copy, actions,
// ordering, handlers, guards and countdown logic are pinned unchanged.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const appRoot = path.resolve(__dirname, "..", "apps", "web", "app");
const read = (relative) => fs.readFileSync(path.join(appRoot, relative), "utf8");

function noNewHex(source, file) {
  const found = source.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.deepEqual(found, [], `${file} must use tokens, found literals: ${found.join(", ")}`);
}

// --- 2. Team identity: strong name, subordinate role, stacked lines ----------

test("team identity splits name from role with tokens only", () => {
  const css = read("console/team/team.module.css");
  noNewHex(css, "team.module.css");
  assert.match(css, /\.personName\s*\{[^}]*font-weight:\s*var\(--fw-strong\)/s);
  assert.match(css, /\.personContact\s*\{[^}]*color:\s*var\(--muted\)/s);
  assert.match(css, /\.personContact\s*\{[^}]*font-size:\s*var\(--text-sm\)/s);
  assert.match(css, /\.personRole small\s*\{[^}]*color:\s*var\(--muted\)/s);
  const workspace = read("console/team/TeamWorkspace.tsx");
  assert.match(workspace, /<h3 className=\{teamStyles\.personName\}>/);
  assert.match(workspace, /<StatusPill tone=\{ROLE_PILL_TONE\[invitation\.role\] \?\? "neutral"\} size="sm">\{roleLabel\(invitation\.role\)\}<\/StatusPill>\s*<small>/);
  assert.match(workspace, />\{account\.name\}<\/button>/);
});

test("team keeps every field, action and section order", () => {
  const workspace = read("console/team/TeamWorkspace.tsx");
  assert.match(workspace, /roleLabel\(account\.role\)/);
  assert.match(workspace, /사용 중지/);
  assert.match(workspace, /<SafeContact value=\{invitation\.email\} \/>/);
  assert.match(workspace, /담당 행사 미지정/);
  assert.match(workspace, /만료 \{expiry\}/);
  assert.match(workspace, /<RevokeInviteButton/);
  assert.match(workspace, /비밀번호 재설정/);
  assert.ok(
    workspace.indexOf('headingId="pending-invites"') < workspace.indexOf('aria-label="구성원 목록"'),
    "pending invites stay above members"
  );
});

// --- 4. Event ledger: quiet countdown, attention only when near ------------

