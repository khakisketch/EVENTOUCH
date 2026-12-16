"use strict";

// DESK-03·04 (docs/design-decisions.md HD5): 스태프 계정은 로그인 뒤 데스크 접속 주소만 /console로 간다. 그 밖의 /console 목적지는 그대로 /staff다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("../apps/web/node_modules/typescript");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const js = ts.transpileModule(read("apps/web/app/login/staff-desk-url.ts"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const sandbox = { exports: {} };
vm.runInNewContext(js, sandbox);
const { isStaffDeskUrl, staffAwareDestination } = sandbox.exports;

test("the desk URL shape is allowed through for a STAFF login", () => {
  for (const url of [
    "/console/events/evt-1/operations?desk=desk-9&as=IN",
    "/console/events/evt-1/operations?as=OUT&desk=desk-9",
    "/console/events/audit-event-378ca2cb/operations?desk=desk-44436c48-6297-4e7d-b0ad-fdfe7d947f4c&as=IN",
  ]) {
    assert.equal(isStaffDeskUrl(url), true, url);
    assert.equal(staffAwareDestination("STAFF", url), url);
  }
});

test("every other console destination, and any malformed desk URL, still goes to /staff", () => {
  for (const url of [
    "/console",
    "/console/events/evt-1",
    "/console/events/evt-1/operations",
    "/console/events/evt-1/operations?setup=1",
    "/console/events/evt-1/operations?desk=desk-9",
    "/console/events/evt-1/operations?desk=desk-9&as=BOTH",
    "/console/events/evt-1/operations?desk=desk-9&as=in",
    "/console/events/evt-1/operations?desk=desk-9&as=IN&setup=1",
    "/console/events/evt-1/operations?desk=desk-9&as=IN&as=OUT",
    "/console/events/evt-1/operations?desk=desk-9&desk=desk-8&as=IN",
    "/console/events/evt-1/operations?desk=../x&as=IN",
    "/console/events/evt-1/operations?desk=desk%2F9&as=IN",
    "/console/events/evt-1/operations?desk=&as=IN",
    "/console/events/evt-1/operations?desk=desk-9&as=IN#ops-desks",
    "/console/events/evt-1/booths?desk=desk-9&as=IN",
    "/console/events/evt-1/operations/extra?desk=desk-9&as=IN",
    "/console/events/../operations?desk=desk-9&as=IN",
    "/console/events/ev t/operations?desk=desk-9&as=IN",
    "/console/events/evt-1/operations?desk=desk-9&as=IN&",
  ]) {
    assert.equal(isStaffDeskUrl(url), false, url);
    assert.equal(staffAwareDestination("STAFF", url), "/staff", url);
  }
});

test("other roles and non-console destinations are untouched", () => {
  assert.equal(staffAwareDestination("MANAGER", "/console/events/evt-1/operations?setup=1"), "/console/events/evt-1/operations?setup=1");
  assert.equal(staffAwareDestination("STAFF", "/staff/events/evt-1"), "/staff/events/evt-1");
  assert.equal(staffAwareDestination("STAFF", "/invite/abc"), "/invite/abc");
});

test("both LoginForm branches use the strict parser, not a prefix check", () => {
  const form = read("apps/web/app/login/LoginForm.tsx");
  assert.equal((form.match(/staffAwareDestination\(role, safeRequested\)/gu) ?? []).length, 2);
  assert.doesNotMatch(form, /role === "STAFF" && safeRequested\.startsWith\("\/console"\)/u);
});

test("id length boundary, look-alike and encoded characters, separators and key case are all refused or accepted exactly", () => {
  const head = "/console/events/";
  const tail = "/operations?desk=desk-9&as=IN";
  // 128자까지만 허용, 129자는 거절(행사·데스크 id 모두).
  assert.equal(isStaffDeskUrl(`${head}${"a".repeat(128)}${tail}`), true, "128 chars");
  assert.equal(isStaffDeskUrl(`${head}${"a".repeat(129)}${tail}`), false, "129 chars");
  assert.equal(isStaffDeskUrl(`${head}evt-1/operations?desk=${"d".repeat(128)}&as=IN`), true, "128-char desk");
  assert.equal(isStaffDeskUrl(`${head}evt-1/operations?desk=${"d".repeat(129)}&as=IN`), false, "129-char desk");
  for (const url of [
    `${head}\u0435vt-1${tail}`, // 키릴 e
    `${head}\uFF45vt-1${tail}`, // 전각 e
    `${head}evt-1/operations?desk=desk\u20109&as=IN`, // 유니코드 하이픈
    `${head}evt-1/operations?desk=\uFF44esk-9&as=IN`, // 전각 d
    `${head}evt%2F1${tail}`, `${head}evt%2f1${tail}`, `${head}evt%252F1${tail}`, // 인코딩된 /
    `${head}evt-1/operations?desk=desk%2F9&as=IN`,
    `${head}evt-1/operations?desk=desk-9&as=%49N`, `${head}evt-1/operations?d%65sk=desk-9&as=IN`,
    `${head}evt-1/operations?&desk=desk-9&as=IN`, `${head}evt-1/operations?desk=desk-9&&as=IN`, // 앞쪽·중복 &
    `${head}evt-1/operations?desk=desk-9&as=IN;x`, `${head}evt-1/operations?desk=desk-9;x=1&as=IN`, // 세미콜론
    `${head}evt-1/operations?DESK=desk-9&as=IN`, `${head}evt-1/operations?desk=desk-9&As=IN`, // 대문자 키
    `${head}evt-1/Operations?desk=desk-9&as=IN`,
    `${head}evt-1/operations?desk=-x&as=IN`, `${head}evt-1/operations?desk=desk-9&as=IN\n`, `${head}evt-1/operations?desk=desk-9&as=IN\u0000`,
  ]) {
    assert.equal(isStaffDeskUrl(url), false, JSON.stringify(url));
    assert.equal(staffAwareDestination("STAFF", url), "/staff", JSON.stringify(url));
  }
  // 대문자 /Console은 /console 경로가 아니라서 이 파서가 건드릴 것이 없고(그대로 404), 데스크 주소로도 인정되지 않는다.
  assert.equal(isStaffDeskUrl("/Console/events/evt-1/operations?desk=desk-9&as=IN"), false);
});
