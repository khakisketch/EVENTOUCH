'use strict';

// One event row, read by everyone in the room at once.
//
// Every phone, venue screen and public picture starts from the same row: the whole event with its people, answers and
// checks. Reading and parsing it takes 10 ms with 300 people and 30 ms with 1,000, and 300 phones ask for it every few
// seconds. So a request first asks only whether the row changed (under 1 ms) and takes the copy already parsed when it did
// not. Nothing older than the question itself is ever answered: a change that was saved before the question is in the answer.
//
// The copy is shared. Whoever reads it must not change it.

const { WITHOUT_LOG } = require('./workspace-columns');

const IDLE_MS = 30000;
const MAX_EVENTS = 20;
// xmin and ctid move with every saved version of a row, whoever wrote it, also where no revision number was raised.
const MARK = "concat_ws('.', e.xmin, e.ctid, w.xmin, w.ctid)";
const FROM = 'FROM events e LEFT JOIN event_workspaces w ON w.event_id = e.id';

function createSharedRows(database, { idleMs = IDLE_MS, maxEvents = MAX_EVENTS } = {}) {
  const held = new Map();
  const loads = new Map();

  function hold(slug, row) {
    const last = held.get(slug);
    if (last) clearTimeout(last.timer);
    held.delete(slug);
    if (!row) return;
    const timer = setTimeout(() => held.delete(slug), idleMs);
    timer.unref?.();
    held.set(slug, { row, timer });
    // The event that was read longest ago makes room.
    for (const [oldest, entry] of held) {
      if (held.size <= maxEvents) break;
      clearTimeout(entry.timer);
      held.delete(oldest);
    }
  }

  async function load(slug) {
    const result = await database.query(
      `SELECT e.id, e.slug, e.payload, ${WITHOUT_LOG} AS workspace_payload, ${MARK} AS mark ${FROM} WHERE e.slug = $1 LIMIT 1`,
      [slug]
    );
    const row = result.rows[0] || null;
    hold(slug, row);
    return row;
  }

  // At most one load per event runs and one waits. A load that is already running may have started before the change this
  // request has seen, so the request takes the one after it, together with everyone else who is waiting.
  function loadShared(slug) {
    const slot = loads.get(slug) || { running: null, next: null };
    loads.set(slug, slot);
    const start = () => {
      slot.next = null;
      slot.running = load(slug).finally(() => {
        slot.running = null;
        if (!slot.next) loads.delete(slug);
      });
      return slot.running;
    };
    if (!slot.running) return start();
    slot.next ||= slot.running.then(start, start);
    return slot.next;
  }

  // The copy of exactly this version, or null: for a caller that has asked for the mark in a statement of its own.
  function match(slug, mark) {
    const entry = held.get(slug);
    if (!entry || !mark || entry.row.mark !== mark) return null;
    entry.timer.refresh();
    return entry.row;
  }

  async function read(slug) {
    const result = await database.query(`SELECT ${MARK} AS mark ${FROM} WHERE e.slug = $1 LIMIT 1`, [slug]);
    const mark = result.rows[0]?.mark;
    if (!mark) { hold(slug, null); return null; }
    return match(slug, mark) || loadShared(slug);
  }

  return { read, match, size: () => held.size };
}

const shared = new WeakMap();
// Every reader of one database shares the same copies.
function sharedRowsOf(database) {
  if (!shared.has(database)) shared.set(database, createSharedRows(database));
  return shared.get(database);
}

module.exports = { ROW_MARK: MARK, createSharedRows, sharedRowsOf };
