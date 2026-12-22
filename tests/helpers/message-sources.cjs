'use strict';

// The message screen's source is split across files (messages/shared, messages/list, MessagingWorkspace.tsx). Source-reading tests
// assert on the behaviour the screen has, not on which file holds it, so they read the whole workspace through this helper.
// Order keeps the original reading order: the pure modules first (they used to sit above the component), the component last.
const fs = require('node:fs');
const path = require('node:path');

const MESSAGES_DIR = path.join(__dirname, '..', '..', 'apps', 'web', 'app', 'console', 'events', '[id]', 'messages');
const SPLIT_DIRS = ['shared', 'list'];

function splitFiles(dir) {
  const full = path.join(MESSAGES_DIR, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter((name) => /\.tsx?$/u.test(name)).sort().map((name) => path.join(full, name));
}

// Files that moved out of MessagingWorkspace.tsx, repo-relative to apps/web/app (for tests that scan a list of files).
function messageSplitSourceFiles() {
  return SPLIT_DIRS.flatMap((dir) => splitFiles(dir)).map((file) => path.relative(path.join(MESSAGES_DIR, '..', '..', '..', '..'), file).split(path.sep).join('/'));
}

function readMessageWorkspaceSource() {
  const parts = SPLIT_DIRS.flatMap((dir) => splitFiles(dir)).map((file) => fs.readFileSync(file, 'utf8'));
  parts.push(fs.readFileSync(path.join(MESSAGES_DIR, 'MessagingWorkspace.tsx'), 'utf8'));
  return parts.join('\n');
}

// The styles are two sheets (2026-12-23): MessageScreens for the three screens, MessagingWorkspace for the popups they share.
function readMessageStyles() {
  return ['MessageScreens.module.css', 'MessagingWorkspace.module.css'].map((name) => fs.readFileSync(path.join(MESSAGES_DIR, name), 'utf8')).join('\n');
}

module.exports = { MESSAGES_DIR, readMessageStyles, messageSplitSourceFiles, readMessageWorkspaceSource };
