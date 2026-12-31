// Shared pure helpers for the server command executors.
//
// domain.js, participants.js and operations.js each defined their own copies
// of these functions. The copies were behaviorally identical, which meant a
// contract change (id format, ticket hashing, bearer parsing) had to be made
// in three places. This module is the single owner; the executors keep their
// own authorize/lock/receipt logic, which genuinely differs per path.
//
// TypeScript runs here without a build step: Node 24 strips erasable types
// when this file is required with its extension (require("./shared.ts")),
// and `npm run server:typecheck` verifies it. Only erasable syntax is
// allowed (no enums, namespaces, or parameter properties) so the runtime
// and the checked source stay the same file.

import { createHash, randomUUID } from "node:crypto";
import { cut } from "../stored-text.mts";

export type StatusError = Error & { status?: number; field?: string; code?: string; details?: Record<string, unknown> };

// `details` is extra, already-authorized context a client may show next to the
// message. It is optional and additive: callers that ignore it behave as before.
export function failure(status: number, message: string, field?: string, code?: string, details?: Record<string, unknown>): StatusError {
  const error: StatusError = new Error(message);
  error.status = status;
  if (field) error.field = field;
  if (code) error.code = code;
  if (details) error.details = details;
  return error;
}

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function list<T>(value: T[] | unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function clean(value: unknown, max = 500): string {
  return cut(String(value === undefined || value === null ? "" : value).trim(), max);
}

export function commandIdentifier(value: unknown): string {
  const id = clean(value, 128);
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) throw failure(400, "요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도하세요", "commandId");
  return id;
}

export function nextId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export function hashTicket(token: unknown): string | null {
  return token ? createHash("sha256").update(String(token)).digest("hex") : null;
}

export const ticketHash = hashTicket;

export type TicketHolder = {
  ticket?: unknown;
  [key: string]: unknown;
};

export function findTicket<T extends TicketHolder>(
  workspace: { participants?: unknown } | null | undefined,
  token: unknown
): T | null {
  const participants = workspace ? (workspace as { participants?: unknown }).participants : undefined;
  return list<T>(participants).find((person) => person !== null && (person as TicketHolder).ticket === token) || null;
}

export function ticketCode(value: unknown): string {
  const raw = clean(value, 2048);
  if (!raw.includes("ticket=")) return raw;
  try {
    const query = raw.slice(raw.indexOf("?") + 1);
    return new URLSearchParams(query).get("ticket") || raw;
  } catch {
    return raw;
  }
}

type FileClient = { query: (sql: string, params: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> };
// `operatorOnly`: reject guest ticket uploads (created_by NULL); for files only an operator may file.
type FileRules = { eventId: unknown; contentTypes: string[]; maxBytes: number; operatorOnly?: boolean };

export async function resolveStoredFile(client: FileClient, input: unknown, { eventId, contentTypes, maxBytes, operatorOnly = false }: FileRules) {
  if (typeof input === 'string') input = { fileId: input };
  const source = object(input);
  if (Object.hasOwn(source, 'data') || Object.hasOwn(source, 'url') || Object.hasOwn(source, 'path')) {
    throw failure(400, '파일은 업로드된 파일 ID로 지정하세요');
  }
  const id = clean(source.fileId || source.id, 160);
  if (!id) throw failure(400, '업로드된 파일을 선택하세요', 'fileId');
  const result = await client.query(
    `SELECT id, original_name, content_type, size_bytes, width_px, height_px, created_by
     FROM stored_files WHERE id = $1 AND event_id = $2 AND deleted_at IS NULL LIMIT 1`,
    [id, String(eventId)]
  );
  const row = result.rows[0];
  if (!row) throw failure(404, '행사에 등록된 파일을 찾을 수 없습니다');
  if (operatorOnly && row.created_by == null) throw failure(400, '운영자 업로드 이미지만 등록할 수 있습니다', 'fileId');
  const size = Number(row.size_bytes);
  if (!contentTypes.includes(String(row.content_type)) || !Number.isSafeInteger(size) || size < 0 || size > maxBytes) {
    throw failure(400, '파일 형식 또는 크기를 확인하세요', 'fileId');
  }
  return {
    fileId: String(row.id),
    name: String(row.original_name),
    type: String(row.content_type),
    size,
    ...(row.width_px && row.height_px ? {width:row.width_px,height:row.height_px} : {}),
  };
}
