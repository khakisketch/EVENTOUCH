import { type ServerError } from "./message-model";

function commandId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `web-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function fingerprintFor(command: string, payload: Record<string, unknown>): string {
  return `${command}|${stableStringify(payload)}`;
}

// Transient responses cannot establish the outcome of an earlier attempt.
function isAmbiguousStatus(status: number): boolean {
  return status >= 500 || [408, 425, 429].includes(status);
}

class CommandFailure extends Error {
  field: string | null;

  constructor(error: ServerError) {
    super(error.message);
    this.field = error.field;
  }
}

function takeCommandId(
  slot: { current: { fingerprint: string; commandId: string; attempted?: boolean } | null },
  fingerprint: string
): string {
  if (slot.current && slot.current.fingerprint === fingerprint) return slot.current.commandId;
  // A freshly staged id has not been transmitted: attempts stay false
  // until the executor actually posts (see executeCampaignCreate), so an
  // unsent or cancelled confirmation never reads as ambiguous.
  const next = { fingerprint, commandId: commandId(), attempted: false };
  slot.current = next;
  return next.commandId;
}

function takeMapCommandId(
  slot: { current: Map<string, { fingerprint: string; commandId: string }> },
  key: string,
  fingerprint: string
): string {
  const existing = slot.current.get(key);
  if (existing && existing.fingerprint === fingerprint) return existing.commandId;
  const next = { fingerprint, commandId: commandId() };
  slot.current.set(key, next);
  return next.commandId;
}

export { commandId, stableStringify, fingerprintFor, isAmbiguousStatus, CommandFailure, takeCommandId, takeMapCommandId };

