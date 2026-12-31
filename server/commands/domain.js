'use strict';

const crypto = require('node:crypto');
const { normalizeEvent, normalizeWorkspace, workspaceChangesForSave } = require('../state');
const { managerWriteAllowed } = require('../event-permissions');
const {
  failure,
  object,
  clean,
  commandIdentifier,
  nextId,
  hashTicket,
  findTicket,
  resolveStoredFile,
} = require('./shared.ts');
const preparation = require('./preparation');
const engagement = require('./engagement');
const contentResults = require('./content-results');
const boothMap = require('./booth-map');
const eventEvidence = require('./event-evidence');
const attendeeExperience = require('./attendee-experience');
const screens = require('./screens');
const screenPress = require('./screen-press');
const { settleDrawSpin } = require('../draw-spin');
const { switchOnFeatures } = require('../feature-on-demand');
const { publicOrigin } = require('../public-origin');
const { createMessagingProvider } = require('../messaging');
const { createBatchQueue, guestGate, operatorGate } = require('../event-queue');
const { sendQueuedCampaign, settleDispatch } = require('../message-outbox');

const COMMANDS = new Set([
  ...preparation.COMMANDS,
  ...engagement.COMMANDS,
  ...contentResults.COMMANDS,
  ...boothMap.COMMANDS,
  ...eventEvidence.COMMANDS,
  ...attendeeExperience.COMMANDS,
  ...screens.COMMANDS,
]);

const GUEST_COMMANDS = new Set([
  'response.submit',
  'draw.enter',
  'question.submit',
  'question.edit',
  'question.like',
  'photo.submit',
  'post.submit',
  'payment.simulate',
  'payment.refund-request',
  ...attendeeExperience.GUEST_COMMANDS,
]);

// What a whole room presses in the same moment: a quiz answer or a poll, an entry, a lucky number, a spin, a vote. Every
// write saves the event as one piece, so 300 presses one after another took 10 seconds, and the ones waiting used up the
// connections of every other event. They are saved together instead. Only for commands that refuse before they change
// anything: a refusal inside a batch must not take the others' changes with it.
const ROOM_COMMANDS = new Set(['response.submit', 'draw.enter', 'lucky.assign', 'roulette.spin', 'vote.ranked']);

// The reviewed basics command must only replay for the exact original
// request, including its concurrency baseline and workspace policy fields.
// Canonicalize object keys so equivalent JSON key ordering still retries.
function reviewedRequestHash(payload) {
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
    }
    return value;
  }
  return crypto.createHash('sha256').update(JSON.stringify(canonical(object(payload)))).digest('hex');
}

function activeTicket(workspace, token, { allowPendingPayment = false } = {}) {
  const participant = findTicket(workspace, token);
  if (!participant || participant.revoked === true || participant.cancelled === true || String(participant.status || '').toUpperCase() === 'CANCELLED') {
    throw failure(404, '티켓 링크를 확인할 수 없습니다');
  }
  const expiry = Date.parse(participant.ticketExpiresAt);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) throw failure(404, '티켓 링크를 확인할 수 없습니다');
  const status = String(participant.status || '').toUpperCase();
  if (status !== 'APPROVED' && !(allowPendingPayment && status === 'PENDING')) {
    throw failure(409, '참가 확정 후 이용할 수 있습니다');
  }
  const payment = String(participant.paymentStatus || '').toUpperCase();
  if (!allowPendingPayment && !['FREE', 'PAID'].includes(payment)) {
    throw failure(409, '결제가 완료된 참가자만 이용할 수 있습니다');
  }
  return participant;
}

async function savedReceipts(client, ids) {
  const found = await client.query(
    'SELECT command_id, event_id, actor_id, org_id, result FROM command_receipts WHERE command_id = ANY($1::text[])', [ids]);
  return new Map(found.rows.map((receipt) => [String(receipt.command_id), receipt]));
}

async function lockEvent(client, eventId) {
  const result = await client.query(
    `SELECT e.id, e.slug, e.client_id, e.org_id, e.payload, e.revision,
            w.payload AS workspace_payload, w.revision AS workspace_revision
     FROM events e JOIN event_workspaces w ON w.event_id = e.id
     WHERE e.id = $1
     FOR UPDATE OF e, w`,
    [String(eventId)]
  );
  return result.rows[0] || null;
}

// Grant verdicts run AFTER the receipt lookup (AGENTS order: idlock ->
// rowlock -> receipt -> permission -> apply), so a committed write retried
// after a permission change still replays. The org boundary (identity, org,
// event-in-org) runs before the receipt via resolveEventAuthority.
async function authorizeGrants(client, event, account, command, org) {
  if (!['AGENCY', 'MANAGER'].includes(org.role)) {
    throw failure(403, '권한을 확인하세요');
  }
  if (org.role === 'MANAGER') {
    const membership = await client.query(
      'SELECT write_permissions FROM memberships WHERE account_id = $1 AND event_id = $2 LIMIT 1 FOR SHARE',
      [String(account.id), event.id]
    );
    if (!membership.rowCount) throw failure(403, '권한을 확인하세요');
    // Same allow-list as the route pre-check (server/event-permissions.js):
    // the executor is authoritative, so an unmapped command is denied here
    // even if a caller bypassed the route gate.
    if (!managerWriteAllowed(membership.rows[0].write_permissions, command)) {
      throw failure(403, '권한을 확인하세요');
    }
  }
  return { id: String(account.id), role: org.role, orgId: org.orgId };
}

function appendAudit(workspace, event, actorId, command, input, id, now, mark, auditDetail) {
  if (!Array.isArray(workspace.audit)) workspace.audit = [];
  // Rejection reasons are intended for the question author, not the
  // organization-wide activity feed. Keep the action, actor and time only.
  // 명령이 지운 항목의 이름처럼 요청 본문에 없는 상세를 넘기면(auditDetail) 그것을 먼저 쓴다.
  const detail = command === 'question.edit.reject' ? '' : clean(auditDetail || input.reason || input.name || input.title || input.text, 300);
  workspace.audit.unshift({
    id,
    type: command,
    actor: String(actorId),
    at: now,
    detail,
    eventId: String(event.id),
    ...mark,
  });
}

function serializableEvent(event) {
  const payload = { ...event };
  delete payload.revision;
  return payload;
}

function createDomainCommands(database, options = {}) {
  // A provider is optional: without one every campaign stays SIMULATED or
  // NEEDS_CONNECTION exactly as before.
  const provider = options.messaging || createMessagingProvider(require('../messaging').providerConfig(options.env));

  async function openEvent(client, eventId) {
    const row = await lockEvent(client, eventId);
    return row ? { row, event: normalizeEvent(row), workspace: normalizeWorkspace(row.workspace_payload) } : null;
  }

  // One request inside the locked event: the answer already saved for it, or who asks, the handler and the audit line.
  // `receipt` is what has to be saved with it; the caller saves the event once, however many requests changed it.
  async function handle(client, loaded, request) {
    const { row, event, workspace } = loaded;
    const { id, command, payload, account, guest, byScreen, ticketToken, screenTokenHash, undo } = request;
    let scope = null;
    let actor = null;
    const screen = byScreen ? await screenPress.resolveScreen(client, event, workspace, screenTokenHash) : null;
    if (!guest && !byScreen) {
      const { resolveEventAuthority } = require('../tenancy');
      try {
        scope = await resolveEventAuthority(client, account, event.id);
      } catch (error) {
        if (!error.status) throw error; // 거절에는 늘 번호가 있다. 데이터베이스가 낸 오류를 권한 탓으로 돌리지 않는다.
        throw failure(error.status, error.message || '권한을 확인하세요', undefined, error.code);
      }
    }

    const receipt = (loaded.receipts || await savedReceipts(client, [id])).get(id);
    if (receipt) {
      const { checkReceiptScope } = require('../tenancy');
      const receiptScope = guest || byScreen ? String(event.orgId || event.org_id || '') : String(scope.orgId || '');
      try {
        checkReceiptScope(receipt, receiptScope || undefined);
      } catch (error) {
        throw failure(409, '같은 작업이 이미 다른 내용으로 처리되었습니다. 화면을 새로 고쳐 결과를 확인하세요', undefined, error.code);
      }
      const stored = object(receipt.result);
      const storedActorId = receipt.actor_id == null ? null : String(receipt.actor_id);
      const expectedActorId = guest || byScreen ? null : String(account.id);
      if (String(receipt.event_id) !== String(event.id) || storedActorId !== expectedActorId ||
        stored.command !== command || (stored.ticketHash || null) !== hashTicket(guest ? ticketToken : null) ||
        (stored.screenId || null) !== (screen ? screen.id : null) || (byScreen && stored.pressRequestHash !== reviewedRequestHash(payload))) {
        throw failure(409, '같은 작업이 이미 다른 내용으로 처리되었습니다. 화면을 새로 고쳐 결과를 확인하세요');
      }
      if (command === 'event.basics.save' && stored.basicsRequestHash !== reviewedRequestHash(payload)) {
        throw failure(409, '이 요청은 다른 행사 정보 저장에 사용되었습니다. 원래 요청을 확인하세요', undefined, 'EVENT_BASICS_RECEIPT_MISMATCH');
      }
      if (command === 'roulette.config.save-reviewed' && stored.rouletteRequestHash !== reviewedRequestHash(payload)) {
        throw failure(409, '이 요청은 다른 룰렛 설정 저장에 사용되었습니다. 원래 요청을 확인하세요', undefined, 'ROULETTE_RECEIPT_MISMATCH');
      }
      if (command.startsWith('quiz.live.') && stored.quizRequestHash !== reviewedRequestHash(payload)) {
        throw failure(409, '이 요청은 다른 퀴즈 진행에 사용되었습니다. 화면을 새로 고쳐 확인하세요', undefined, 'QUIZ_RECEIPT_MISMATCH');
      }
      if (['lucky.config.save-reviewed', 'lucky.preassign-reviewed', 'lucky.preassign-range-reviewed'].includes(command) && stored.luckyRequestHash !== reviewedRequestHash(payload)) {
        throw failure(409, '이 요청은 다른 번호 배정에 사용되었습니다. 원래 요청을 확인하세요', undefined, 'LUCKY_RECEIPT_MISMATCH');
      }
      if (['message.create-reviewed', 'message.create-charset-reviewed', 'message.retry-charset-reviewed', 'message.record-provider-check'].includes(command) &&
          stored.reviewedRequestHash !== reviewedRequestHash(payload)) {
        throw failure(409, '이 요청은 다른 발송 작업에 사용되었습니다. 원래 발송 내역을 확인하세요', undefined, 'MESSAGE_RECEIPT_MISMATCH');
      }
      if (guest) {
        const participant = findTicket(workspace, ticketToken);
        if (!participant || (stored.participantId && String(stored.participantId) !== String(participant.id))) {
          throw failure(404, '티켓 링크를 확인할 수 없습니다');
        }
        const expiry = Date.parse(participant.ticketExpiresAt);
        const active = participant.revoked !== true && participant.cancelled !== true && String(participant.status || '').toUpperCase() !== 'CANCELLED' &&
          Number.isFinite(expiry) && expiry > Date.now();
        const paymentReplay = command.startsWith('payment.');
        if (!active && !paymentReplay) throw failure(404, '티켓 링크를 확인할 수 없습니다');
        actor = participant;
      }
      const response = object(stored.response);
      const input = object(payload);
      if (command === 'message.sync' && Object.hasOwn(input, 'id') &&
        object(response.message).id !== clean(input.id, 120)) {
        throw failure(409, '앞에서 확인하던 메시지와 다릅니다. 보낸 내역에서 다시 확인하세요.', 'id');
      }
      return { outcome: { status: 200, body: structuredClone(response), replayed: true } };
    }

    // Grant verdicts only when no receipt matched (see authorizeGrants).
    if (guest) {
      actor = activeTicket(workspace, ticketToken, { allowPendingPayment: command === 'payment.simulate' });
    } else if (screen) {
      actor = { id: `screen:${screen.id}`, role: 'SCREEN', orgId: event.orgId };
    } else {
      actor = await authorizeGrants(client, event, account, command, scope);
    }

    const input = object(payload);
    const now = request.at || new Date().toISOString();
    loaded.before ||= structuredClone(workspace);
    const ctx = {
      client,
      event,
      workspace,
      rawWorkspace: row.workspace_payload,
      actor,
      input,
      command,
      commandId: id,
      now,
      guest,
      ticketToken: guest ? ticketToken : null,
      participant: guest ? actor : null,
      screen,
      clean,
      fail: failure,
      // The deployment provider credentials are legacy-org bound: a new
      // org's campaign never sends through them, it records NEEDS_CONNECTION.
      messaging: { connected: Boolean(provider && provider.state && provider.state.connected) &&
        String(event.orgId || '') === String(require('../tenancy').LEGACY_ORG_ID),
        alimtalkReady: provider?.state?.alimtalkReady === true && String(event.orgId || '') === String(require('../tenancy').LEGACY_ORG_ID),
        alimtalkChannel: String(event.orgId || '') === String(require('../tenancy').LEGACY_ORG_ID) ? provider?.state?.alimtalkChannel || null : null,
        provider: provider?.state?.provider === 'solapi' && String(event.orgId || '') === String(require('../tenancy').LEGACY_ORG_ID) ? 'solapi' : null },
      makeId: nextId,
      resolveFile: (file, rules) => resolveStoredFile(client, file, rules),
      onFailure: (step) => { undo.push(step); },
    };

    if (String(event.stage).toUpperCase() === 'ARCHIVED') {
      throw failure(409, '보관된 행사는 변경할 수 없습니다');
    }
    // 만들거나 띄우는 명령은 필요한 기능을 같은 트랜잭션에서 켠다(콘솔에는 기능 목록이 없다: server/feature-on-demand.js).
    const switchedOn = !guest && !screen && switchOnFeatures(event, command, input, workspace);
    const result = screen
      ? await screenPress.apply(ctx)
      : boothMap.COMMANDS.has(command)
      ? await boothMap.apply(ctx)
      : preparation.COMMANDS.has(command)
      ? await preparation.apply(ctx)
      : engagement.COMMANDS.has(command)
        ? await engagement.apply(ctx)
        : eventEvidence.COMMANDS.has(command)
          ? await eventEvidence.apply(ctx)
          : attendeeExperience.COMMANDS.has(command)
            ? await attendeeExperience.apply(ctx)
            : screens.COMMANDS.has(command)
              ? await screens.apply(ctx)
              : await contentResults.apply(ctx);
    // A stage spin lives only while its draw scene is on air. Any command that moves the venue board elsewhere,
    // closes or fills the program, or switches a feature off ends it here, in the same transaction, so no writer
    // has to remember it and no unstarted spin comes back later (rules: server/draw-spin.js).
    settleDrawSpin(workspace, event.features, Date.parse(now));

    appendAudit(workspace, event, actor.id, command, input, id, now,
      guest ? { guest: true } : screen ? { screenName: clean(screen.name, 60) } : {}, result.auditDetail);
    const response = result.body || {};
    return {
      eventChanged: Boolean(result.eventChanged || switchedOn),
      receipt: {
        command_id: id, event_id: event.id, actor_id: guest || screen ? null : actor.id,
        org_id: guest ? (event.orgId || event.org_id || null) : (actor.orgId || actor.org_id || null),
        result: {
          command,
          response,
          ...(command === 'event.basics.save' ? { basicsRequestHash: reviewedRequestHash(payload) } : {}),
          ...(command === 'roulette.config.save-reviewed' ? { rouletteRequestHash: reviewedRequestHash(payload) } : {}),
          ...(command.startsWith('quiz.live.') ? { quizRequestHash: reviewedRequestHash(payload) } : {}),
          ...(['lucky.config.save-reviewed', 'lucky.preassign-reviewed', 'lucky.preassign-range-reviewed'].includes(command) ? { luckyRequestHash: reviewedRequestHash(payload) } : {}),
          ...(['message.create-reviewed', 'message.create-charset-reviewed', 'message.retry-charset-reviewed', 'message.record-provider-check'].includes(command) ? { reviewedRequestHash: reviewedRequestHash(payload) } : {}),
          ticketHash: hashTicket(guest ? ticketToken : null),
          participantId: guest ? actor.id : null,
          ...(screen ? { screenId: screen.id, pressRequestHash: reviewedRequestHash(payload) } : {}),
        },
      },
      outcome: {
        status: result.status || 200, body: response, replayed: false, dispatch: result.dispatch || null,
        resolvePending: result.resolvePending === true, resolveCampaignId: result.resolveCampaignId,
        templateReview: result.templateReview || null,
        // 한 번만 돌려주는 비밀(스크린 주소 토큰). 영수증·감사에는 body만 들어가고 이것은 들어가지 않는다.
        secret: result.secret || null,
      },
    };
  }

  async function save(client, { row, event, before, workspace }, applied) {
    await client.query(
      `UPDATE event_workspaces
       SET payload = $2::jsonb, revision = revision + 1, updated_at = now()
       WHERE event_id = $1`,
      [event.id, JSON.stringify(workspaceChangesForSave(row.workspace_payload, before, workspace))]
    );
    if (applied.some((done) => done.eventChanged)) {
      try {
        await client.query(
          `UPDATE events
           SET slug = $2, client_id = $3, payload = $4::jsonb,
               revision = revision + 1, updated_at = now()
           WHERE id = $1`,
          [event.id, event.slug, event.clientId, JSON.stringify(serializableEvent(event))]
        );
      } catch (error) {
        // Concurrent settings updates on different events pass the
        // pre-check SELECT together (per-event row locks do not serialize
        // a shared slug), so the UNIQUE(slug) constraint is the arbiter.
        // Translate it to the same 409 contract as the pre-check instead
        // of leaking a raw database error as 500.
        if (error && error.code === '23505') {
          throw failure(409, '이미 사용 중인 행사 주소 코드입니다', 'slug');
        }
        throw error;
      }
    }
    await client.query(
      `INSERT INTO command_receipts (command_id, event_id, actor_id, org_id, result)
       SELECT added.command_id, added.event_id, added.actor_id, added.org_id, added.result
       FROM jsonb_to_recordset($1::jsonb) AS added(command_id text, event_id text, actor_id text, org_id text, result jsonb)`,
      [JSON.stringify(applied.map((done) => done.receipt))]
    );
  }

  // Everyone in the room who is waiting for this event, in one transaction and in the order they arrived.
  const room = createBatchQueue((eventId, requests) => database.transaction(async (client) => {
    const ids = [...new Set(requests.map((request) => request.id))].sort();
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended(id, 0)) FROM unnest($1::text[]) AS id', [ids]);
    const loaded = await openEvent(client, eventId);
    if (!loaded) return requests.map(() => ({ error: failure(404, '요청한 행사를 찾을 수 없습니다') }));
    loaded.receipts = await savedReceipts(client, ids);
    const outcomes = [];
    const applied = [];
    for (const request of requests) {
      try {
        const done = await handle(client, loaded, request);
        if (done.receipt) {
          applied.push(done);
          // The same press sent twice, both waiting here: the second gets the first one's answer.
          loaded.receipts.set(request.id, done.receipt);
        }
        outcomes.push({ value: done.outcome });
      } catch (error) {
        // Refusals are raised before anything changes. Anything else undoes the batch (server/event-queue.js tries again without
        // the one that broke it).
        if (!error.status) throw error;
        outcomes.push({ error });
      }
    }
    if (applied.length) await save(client, loaded, applied);
    return outcomes;
  }));

  async function execute({
    eventId,
    commandId: rawId,
    command,
    payload,
    account,
    ticketToken: rawTicketToken,
    screenTokenHash,
  }) {
    // A TV acts only through its own command, and that command only through a TV's address: no account or ticket can send it.
    const byScreen = Boolean(screenTokenHash);
    if (!(byScreen ? screenPress.COMMANDS : COMMANDS).has(command)) throw failure(400, '지원하지 않는 행사 작업입니다', 'command');
    const id = commandIdentifier(rawId);
    const ticketToken = GUEST_COMMANDS.has(command) ? clean(rawTicketToken, 2048) : '';
    const guest = GUEST_COMMANDS.has(command);
    if (guest && !ticketToken) throw failure(401, '티켓 링크를 확인하세요');
    if (!guest && !byScreen && (!account || !account.id)) throw failure(401, '로그인이 필요합니다');

    // Steps a command took outside the database (a TV number held in memory): taken back when nothing was saved.
    const undo = [];
    const request = { id, command, payload, account, guest, byScreen, ticketToken, screenTokenHash, undo };
    const alone = () => database.transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [id]);
      const loaded = await openEvent(client, eventId);
      if (!loaded) throw failure(404, '요청한 행사를 찾을 수 없습니다');
      const done = await handle(client, loaded, request);
      if (done.receipt) await save(client, loaded, [done]);
      return done.outcome;
    }).catch((error) => {
      for (const step of undo) step();
      throw error;
    });
    // The quiz ranks equal scores by who answered first: the time is when the answer reached the server, not its turn here.
    const outcome = ROOM_COMMANDS.has(command) ? await room(String(eventId), { ...request, at: new Date().toISOString() })
      : await (guest ? guestGate : operatorGate)(String(eventId), alone);

    // 비밀은 처음 처리된 응답에만 붙인다. 같은 commandId의 재전송(replayed)에는 없다.
    if (outcome.secret && !outcome.replayed) {
      outcome.body = { ...outcome.body, access: { token: outcome.secret.token, publicBase: publicOrigin() } };
    }
    delete outcome.secret;

    // The provider call happens after commit on purpose. Failing to send
    // must not roll back a command the operator already saw succeed; it
    // leaves a campaign they can retry.
    // Delivery confirmation talks to the provider, so it runs after commit
    // for the same reason the send does.
    if (outcome.resolvePending && provider && eventId) {
      try {
        const resolved = await require('../messaging').resolveDelivery(database, provider, eventId, { campaignId: outcome.resolveCampaignId });
        if (outcome.body) {
          outcome.body.sync = {
            resolved: resolved.resolved, pending: resolved.pending,
            total: resolved.skipped ? undefined : resolved.total ?? 0,
          };
          // Answer with the state polling just established rather than the
          // pre-poll snapshot, or the operator would keep seeing SENDING.
          const wanted = outcome.body.message && outcome.body.message.id;
          const actual = (resolved.messages || []).find((item) => item.id === wanted);
          if (actual) outcome.body.message = actual;
        }
      } catch (error) {
        process.stderr.write('[eventouch] delivery resolve failed: ' + (error && error.message) + '\n');
      }
    }

    // Kakao template review: same rule, after commit. A lost answer leaves the template REQUESTING; the next check
    // or request looks it up at the supplier by name.
    if (outcome.templateReview && provider) {
      try {
        const template = await require('../alimtalk-review').runTemplateReview(database, provider, { eventId, ...outcome.templateReview });
        if (template) outcome.body = { ...outcome.body, template };
      } catch (error) {
        process.stderr.write('[eventouch] template review failed: ' + (error && error.message) + '\n');
      }
    }

    if (outcome.dispatch && provider) {
      try {
        const sent = await sendQueuedCampaign(database, provider, outcome.dispatch, { fileStorage: options.fileStorage });
        // Answer with the outcome the operator actually cares about rather
        // than the intermediate SENDING state.
        if (sent && sent.message && outcome.body && outcome.body.message) {
          outcome.body.message = sent.message;
        }
        // The outcome is now recorded in the workspace, so the queued intent
        // is settled. A settle failure must not fail the response the send
        // already completed; the drain treats a leftover row whose campaign
        // already has an outcome as settled without re-sending.
        try {
          await settleDispatch(database, outcome.dispatch.messageId);
        } catch (settleError) {
          process.stderr.write('[eventouch] outbox settle failed: ' + (settleError && settleError.message) + '\n');
        }
      } catch (error) {
        process.stderr.write('[eventouch] campaign dispatch failed: ' + (error && error.message) + '\n');
        // The outcome was NOT recorded, so the outbox row stays queued: a
        // later drain replays the send instead of losing it silently.
      }
    }
    return outcome;
  }

  return {
    execute,
    supports(command) {
      return COMMANDS.has(command);
    },
    isGuestCommand(command) {
      return GUEST_COMMANDS.has(command);
    },
  };
}

module.exports = { createDomainCommands, COMMANDS, GUEST_COMMANDS };
