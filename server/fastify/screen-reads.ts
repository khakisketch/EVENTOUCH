// Fastify route boundary: independent screen reads (읽기 전용 스크린 주소).
//
//   GET /api/public/screens/:token          current snapshot (envelope contract in server/screen-projection.js)
//   GET /api/public/screens/:token/stream   SSE: `state` on connect and on change, `ping`, `gone`, `bye`
//   GET /api/public/screens/:token/alive    204, presence only (no body, no version header). 404/410 still tell a long-lived SSE client its screen is gone
//   POST /api/public/tv                     a TV asks for its number: { code, token, expiresInMs } (server/tv-pairing.js). Nothing is stored in the database
//
// The token is a bearer secret: it is never logged (request-observability.ts maps these paths to a template),
// never echoed, and an invalid, unknown, revoked or deleted token always answers the same 404. A screen whose
// event ended or was archived answers 410. There is no event write route here: a number only waits in memory until an operator types it. Every response is
// no-store. server.js dispatches these paths before the generic /api/public branch.
//
// Like the other server TypeScript modules this runs without a build step (Node 24 type stripping) and is
// verified by `npm run server:typecheck`.

import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { IncomingMessage, ServerResponse } from "node:http";
import { decodedSegment } from "./legacy-http.mts";
import { reportUnexpectedError } from "../request-observability.ts";

type Row = Record<string, unknown>;

export type ScreenReadsDeps = {
  /** Null without a database (503). */
  database: unknown | null;
  hub: {
    open: (input: { tokenHash: string; eventId: string; screenId: string; req: IncomingMessage; res: ServerResponse }) => unknown | null;
    sendInitial: (conn: unknown) => Promise<unknown>;
    rateLimited: (tokenHash: string, kind?: "snapshot" | "alive" | "connect") => boolean;
    touchPresence: (tokenHash: string, transport: "sse" | "poll") => void;
    /** Test-only hooks. `afterCheck` runs between the cheap token check and hub.open (RT-03 proof). */
    hooks?: { afterCheck?: () => Promise<void> | void };
  } | null;
  projection: {
    isTokenShape: (token: unknown) => boolean;
    tokenHashOf: (token: string) => string;
    loadScreen: (database: unknown, tokenHash: string) => Promise<Row | null>;
    loadScreenVersion: (database: unknown, tokenHash: string) => Promise<{ eventId: string; screenId: string; stage: string; v: string; screen: unknown } | null>;
    evaluateScreen: (row: Row, now?: number) => { kind: "ok" | "gone" | "closed"; envelope?: unknown };
  };
  /** The waiting list of TVs that show a number (server/tv-pairing.js). */
  pairing?: { issue: (address: string) => { code: string; token: string; expiresInMs: number } | null };
  clientAddress?: (req: IncomingMessage) => string;
};

const NOT_FOUND = "스크린 주소를 확인할 수 없습니다";
const CLOSED = "행사가 종료되어 이 스크린을 더 이상 쓸 수 없습니다";
const TOO_FAST = "요청이 너무 잦습니다. 잠시 뒤 다시 시도하세요";
const STREAM_LIMIT = "지금은 스크린 연결을 더 받을 수 없습니다. 잠시 뒤 다시 시도하세요";
const TV_BUSY = "지금은 번호를 만들 수 없습니다. 잠시 뒤 다시 시도하세요";
const NO_DATABASE = "데이터베이스를 사용할 수 없습니다";
const GENERIC_FAILURE = "요청을 처리하지 못했습니다";

function notFound(reply: FastifyReply) {
  return reply.code(404).send({ error: NOT_FOUND, code: "SCREEN_NOT_FOUND" });
}

function tooFast(reply: FastifyReply) {
  return reply.code(429).header("retry-after", "1").send({ error: TOO_FAST, code: "SCREEN_RATE_LIMITED" });
}

function closed(reply: FastifyReply) {
  return reply.code(410).send({ error: CLOSED, code: "SCREEN_EVENT_CLOSED" });
}

async function screenRead(deps: ScreenReadsDeps, request: FastifyRequest, reply: FastifyReply) {
  const urlPath = String(request.raw.url || "/").split("?")[0];
  const parts = urlPath.split("/").filter(Boolean);
  // parts: api, public, screens, :token, [stream | alive]
  const operation = parts.length === 4 ? "snapshot" : parts.length === 5 ? parts[4] : "";
  if (!["snapshot", "stream", "alive"].includes(operation)) return notFound(reply);
  if (!deps.database || !deps.hub) return reply.code(503).send({ error: NO_DATABASE });
  const token = decodedSegment(parts[3]);
  if (token === null || !deps.projection.isTokenShape(token)) return notFound(reply);
  const { projection, hub, database } = deps;
  const tokenHash = projection.tokenHashOf(token);

  try {
    if (operation === "alive") {
      if (hub.rateLimited(tokenHash, "alive")) return tooFast(reply);
      const found = await projection.loadScreenVersion(database, tokenHash);
      if (!found || !found.screen) return notFound(reply);
      if (found.stage === "ENDED" || found.stage === "ARCHIVED") return closed(reply);
      hub.touchPresence(tokenHash, "sse");
      return reply.code(204).send();
    }

    if (operation === "stream") {
      // 연결은 가벼운 확인(토큰·행사 단계·스크린 존재)만 한다. 작업공간 전체는 등록 뒤 허브가 한 번만 읽는다.
      if (hub.rateLimited(tokenHash, "connect")) return tooFast(reply);
      const found = await projection.loadScreenVersion(database, tokenHash);
      if (!found || !found.screen) return notFound(reply);
      if (found.stage === "ENDED" || found.stage === "ARCHIVED") return closed(reply);
      if (hub.hooks && hub.hooks.afterCheck) await hub.hooks.afterCheck();
      // 등록(open)을 첫 읽기보다 먼저 하므로 확인과 첫 읽기 사이에 커밋된 변경도 놓치지 않는다(RT-03).
      const connection = hub.open({ tokenHash, eventId: found.eventId, screenId: found.screenId, req: request.raw, res: reply.raw });
      if (!connection) return reply.code(503).header("retry-after", "3").send({ error: STREAM_LIMIT, code: "SCREEN_STREAM_LIMIT" });
      reply.hijack();
      hub.touchPresence(tokenHash, "sse");
      await hub.sendInitial(connection);
      return reply;
    }

    if (hub.rateLimited(tokenHash, "snapshot")) return tooFast(reply);
    const row = await projection.loadScreen(database, tokenHash);
    if (!row) return notFound(reply);
    const verdict = projection.evaluateScreen(row);
    if (verdict.kind === "gone") return notFound(reply);
    if (verdict.kind === "closed") return closed(reply);

    hub.touchPresence(tokenHash, "poll");
    return reply.send(verdict.envelope);
  } catch (error) {
    reportUnexpectedError(request.raw, error);
    if (reply.sent || reply.raw.headersSent) {
      reply.raw.destroy();
      return reply;
    }
    return reply.code(500).send({ error: GENERIC_FAILURE });
  }
}

export function buildScreenReadsApp(deps: ScreenReadsDeps): FastifyInstance {
  const app = fastify({
    logger: false,
    frameworkErrors: (error, request, reply) => {
      // Undecodable path (FST_ERR_BAD_URL) or any framework failure: the same uniform answer, no echo.
      const rawRequest = request as unknown as FastifyRequest;
      const rawReply = reply as unknown as FastifyReply;
      rawReply.header("cache-control", "no-store");
      if (error.code === "FST_ERR_BAD_URL") return notFound(rawReply);
      reportUnexpectedError(rawRequest.raw, error);
      return rawReply.code(500).send({ error: GENERIC_FAILURE });
    },
  });

  app.addHook("onError", async (request, _reply, error) => reportUnexpectedError(request.raw, error));
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get("/api/public/screens/*", async (request, reply) => screenRead(deps, request, reply));
  app.post("/api/public/tv", async (request, reply) => {
    if (!deps.database || !deps.pairing) return reply.code(503).send({ error: NO_DATABASE });
    const issued = deps.pairing.issue(deps.clientAddress ? deps.clientAddress(request.raw) : "");
    if (!issued) return reply.code(429).header("retry-after", "5").send({ error: TV_BUSY, code: "TV_CODE_BUSY" });
    return reply.send(issued);
  });
  return app;
}

/** Which requests this boundary owns; server.js dispatches exactly these before the generic public branch. */
export function screenReadsPath(urlPath: string, method: string): boolean {
  return (method === "GET" && urlPath.startsWith("/api/public/screens/")) || (method === "POST" && urlPath === "/api/public/tv");
}
