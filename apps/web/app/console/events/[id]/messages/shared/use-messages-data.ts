import { withBasicTemplates } from "../../../../../../lib/basic-templates.cjs";
import { canWriteEvent } from "../../../../../../lib/event-capabilities";
import { readCloseSnapshot } from "../../../../console-event-close";
import {
  asRecord,
  parseAutoNotify,
  parseCampaign,
  parseOrgIntegrations,
  parseParticipant,
  parseTemplate,
  text,
  type MessageSchedule,
  type ReadyState,
} from "./message-model";

// The bootstrap parsing of the message screens, as one pure function: no state, refs or network. The caller owns every side
// effect of a load (the new-org mock lock, the recipient re-check cleanup, the archive notice, the server clock) and runs them
// from this result in the same order as before.
export type MessagesBootstrapParse =
  | { kind: "invalid" }
  | { kind: "notFound" }
  | { kind: "ready"; ready: ReadyState; hasRecipientReviewVersions: boolean };

export function parseMessagesBootstrap(input: { eventId: string; meOk: boolean; bootstrapOk: boolean; meData: unknown; bootstrapData: unknown }): MessagesBootstrapParse {
  const { eventId } = input;
  const user = asRecord(asRecord(input.meData)?.user);
  const root = asRecord(input.bootstrapData);
  const bootstrap = asRecord(root?.state);
  if (!input.meOk || !input.bootstrapOk || !user || !bootstrap) return { kind: "invalid" };
  const role = text(user.role);
  const myId = text(user.id);
  // Retain the raw membership grant: omitted write means full access,
  // [] means read-only. Never default a missing grant to [] here.
  const memberships: Array<{ accountId: string; eventId: string; write?: unknown }> = Array.isArray(bootstrap.memberships)
    ? bootstrap.memberships.flatMap((value) => {
        const item = asRecord(value);
        if (!item || typeof item.accountId !== "string" || typeof item.eventId !== "string") return [];
        return [{ accountId: item.accountId, eventId: item.eventId, write: item.write }];
      })
    : [];
  const canManage = role === "AGENCY" || (role === "MANAGER" && memberships.some(
    (membership) => membership.accountId === myId && membership.eventId === eventId
  ));
  // messages scope for sends/templates, settings scope for event.stage
  // archive (server/event-permissions.js authority). Unknown membership
  // shapes are accepted by the helper; a throw never blocks reads.
  let canWriteMessages = canManage;
  let canArchive = canManage;
  try {
    canWriteMessages = canWriteEvent({ role, userId: myId, memberships, eventId }, "message.create-reviewed");
  } catch {
    canWriteMessages = canManage;
  }
  try {
    canArchive = canWriteEvent({ role, userId: myId, memberships, eventId }, "event.stage");
  } catch {
    canArchive = canManage;
  }
  const events = Array.isArray(bootstrap.events) ? bootstrap.events : [];
  const event = events.map(asRecord).find((item) => item?.id === eventId);
  const workspaces = asRecord(bootstrap.workspaces);
  const workspace = asRecord(workspaces?.[eventId]);
  if (!event || !workspace) return { kind: "notFound" };
  const clients = Array.isArray(bootstrap.clients) ? bootstrap.clients : [];
  const client = clients.map(asRecord).find((item) => item?.id === event.clientId);
  const venue = asRecord(workspace.venue);
  const scopedIntegrations = parseOrgIntegrations(bootstrap.integrations);
  const schedule = asRecord(bootstrap.messageSchedule);
  const messageSchedule: MessageSchedule | null = schedule && typeof schedule.autoConfigured === "boolean" &&
    typeof schedule.eligibleForAuto === "boolean" && typeof schedule.workerStarted === "boolean"
    ? { observedAt: text(schedule.observedAt), autoConfigured: schedule.autoConfigured, eligibleForAuto: schedule.eligibleForAuto,
        workerStarted: schedule.workerStarted, lastAttemptAt: text(schedule.lastAttemptAt), lastResult: text(schedule.lastResult),
        blocked: Array.isArray(schedule.blocked) ? schedule.blocked.flatMap((value) => {
          const item = asRecord(value);
          return item && typeof item.id === "string" && typeof item.reason === "string" && item.reason.length > 0
            ? [{ id: item.id, reason: item.reason, missing: typeof item.missing === "number" ? item.missing : 0 }] : [];
        }) : [] }
    : null;
  const recipientReviewVersions = asRecord(bootstrap.recipientReviewVersions);
  const participants = Array.isArray(workspace.participants) ? workspace.participants.flatMap((value) => {
    const parsed = parseParticipant(value, recipientReviewVersions);
    return parsed ? [parsed] : [];
  }) : [];
  return {
    kind: "ready",
    hasRecipientReviewVersions: Boolean(recipientReviewVersions),
    ready: {
      kind: "ready",
      closeSnapshot: readCloseSnapshot(event, workspace),
      eventName: text(event.name, eventId),
      eventDate: text(event.date),
      stage: text(event.stage).toUpperCase(),
      eventMeta: {
        clientName: text(client?.name),
        date: text(event.date),
        start: text(event.start),
        end: text(event.end),
        venue: text(venue?.name) || text(event.venue),
      },
      canManage,
      canWriteMessages,
      canArchive,
      // Display authority for the send path below: the current org's
      // scoped integrations. Never /api/health (process-shared legacy
      // state). Sending behavior is untouched by this value, except the
      // new-org simulation lock applied by the caller.
      integrations: scopedIntegrations,
      messageSchedule,
      participants,
      // The event's own templates, then the five basic messages every event has.
      templates: withBasicTemplates(workspace.templates).flatMap((value) => {
        const parsed = parseTemplate(value);
        return parsed ? [parsed] : [];
      }),
      campaigns: Array.isArray(workspace.messages)
        ? workspace.messages.flatMap((value) => {
            const parsed = parseCampaign(value);
            return parsed ? [parsed] : [];
          })
        : [],
      autoNotify: parseAutoNotify(workspace.autoNotify),
    },
  };
}
