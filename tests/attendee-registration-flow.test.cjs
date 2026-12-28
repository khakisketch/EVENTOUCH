// Attendee registration: the form states the outcome, recovers from a
// duplicate application, and explains phone verification before the user
// starts while placing the request action after its required phone input.
"use strict";

const assert = require("node:assert/strict");
const { readRegisterSource } = require("./helpers/register-sources.cjs");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const form = readRegisterSource();

test("the form does not tell attendees to keep a browser tab open", () => {
  // Reopened 2026-11-24: the signup cookie reopens the ticket in the same browser, so "탭을 닫지 마세요"
  // was wrong; where the ticket reopens is said once, on the ticket screen.
  assert.doesNotMatch(form, /탭을 닫지 마세요|브라우저 탭/u);
});

test("the supplied field order is rendered without regrouping", () => {
  assert.doesNotMatch(form, /fields\.(?:filter|sort|reverse|splice)\(/u);
});

test("a duplicate application offers the way back to the ticket", () => {
  // Reopened 2026-11-24: the duplicate was said three times (field error, panel, progress line).
  // The rejection is said once by the field; the panel is the next action ("내 티켓 열기"), the progress
  // line names that next step instead of repeating the rejection.
  assert.match(form, /alreadyRegistered/u);
  assert.doesNotMatch(form, /이미 신청하신 연락처로 등록되어 있습니다/u);
  assert.match(form, /내 티켓 열기/u);
  assert.match(form, /ticket\/recover/u);
});
