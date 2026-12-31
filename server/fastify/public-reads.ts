// Fastify route boundary, second increment: the public reads.
//
// The HTTP layer migrates route by route. health.ts took GET /api/health;
// this module owns the three read shapes under GET /api/public/* that the
// attendee web, the ticket screen and the venue display share:
//
//   GET /api/public/events/:slug            public event projection
//   GET /api/public/events/:slug/ticket     ticket by bearer or browser session
//   GET /api/public/events/:slug/files/:id  attendee-visible file bytes
//
// server.js delegates exactly these GET requests to this app. Writes under
// /api/public (verification codes, guest photo uploads) stay on the legacy
// router until their own slice moves. Status, body and headers match the
// hand-rolled path, including the legacy fall-through answers for unknown
// shapes, malformed percent-encoding (where Fastify would otherwise answer
// its own 400) and the no-database 503.
//
// Like the other server TypeScript modules this runs without a build step
// (Node 24 type stripping) and is verified by `npm run server:typecheck`.

import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { bearerToken, decodedSegment, errorStatus } from "./legacy-http.mts";
import { reportUnexpectedError } from "../request-observability.ts";

export type PublicEventReader = {
  loadPublicEvent: (slug: string) => Promise<unknown | null>;
  loadTicket: (slug: string, token: string) => Promise<unknown | null>;
  loadSessionTicket: (slug: string, cookieHeader: string | undefined) => Promise<unknown | null>;
};

export type PublicFile = {
  openReadStream: () => Promise<Readable>;
  type: string;
  size: number;
};

export type PublicReadsDeps = {
  /** Public projections; null without a database (legacy 503 answer). */
  events: PublicEventReader | null;
  /** Attendee session reader for the same-browser ticket fallback. */
  resolveSession: ((cookieHeader: string | undefined) => Promise<{ grants?: unknown } | null>) | null;
  /** Public file reader for attendee-visible images; null without a database. */
  readPublicFile: ((input: { slug: string | null; fileId: string | null }) => Promise<PublicFile>) | null;
  /** Same message rule as server/http.js: only explicit failures echo. */
  failureMessage: (error: unknown, fallback: string) => string;
  /** The event's own big-screen page read its content just now (server/main-screen-presence.js). */
  boardRead?: (slug: string) => void;
};

const NOT_FOUND_API = "요청한 API를 찾을 수 없습니다";
const NOT_FOUND_EVENT = "요청한 행사를 찾을 수 없습니다";
const NOT_FOUND_TICKET = "티켓 링크를 확인할 수 없습니다";
const NOT_FOUND_FILE = "파일을 찾을 수 없습니다";
const FILE_READ_FAILURE = "파일을 읽지 못했습니다";
const NO_DATABASE = "데이터베이스를 사용할 수 없습니다";
const GENERIC_FAILURE = "요청을 처리하지 못했습니다";

// The legacy file-read branch echoed an explicit failure's own message and
// hid unexpected internals behind the Korean fallback.
function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

// GET /api/public/* that matches no read shape, with or without a database.
function fallThrough(deps: PublicReadsDeps, reply: FastifyReply) {
  if (!deps.events) return reply.code(503).send({ error: NO_DATABASE });
  return reply.code(404).send({ error: NOT_FOUND_API });
}

// Malformed percent-encoding: the legacy router parsed segments itself, so a
// bad escape still landed in a normal branch. Replay that branch decision
// from the raw path instead of Fastify's framework 400. The onRequest hook
// never ran here, so no-store is set explicitly.
function malformedUrl(deps: PublicReadsDeps, request: FastifyRequest, reply: FastifyReply) {
  reply.header("cache-control", "no-store");
  const urlPath = String(request.raw.url || "/").split("?")[0];
  const parts = urlPath.split("/").filter(Boolean);
  if (!deps.events) return reply.code(503).send({ error: NO_DATABASE });
  if (parts[2] === "events" && parts[4] === "files" && parts.length === 6 && deps.readPublicFile) {
    // A slug or file id that cannot decode never resolved to a file.
    return reply.code(404).send({ error: NOT_FOUND_FILE });
  }
  if (parts[2] === "events" && (parts.length === 4 || (parts.length === 5 && parts[4] === "ticket"))) {
    return reply.code(404).send({ error: NOT_FOUND_EVENT });
  }
  return reply.code(404).send({ error: NOT_FOUND_API });
}

async function publicRead(deps: PublicReadsDeps, request: FastifyRequest, reply: FastifyReply) {
  const events = deps.events;
  const urlPath = String(request.raw.url || "/").split("?")[0];
  const parts = urlPath.split("/").filter(Boolean);
  if (!events) return reply.code(503).send({ error: NO_DATABASE });

  if (parts[2] === "events" && parts[4] === "files" && parts.length === 6) {
    if (!deps.readPublicFile) return reply.code(404).send({ error: NOT_FOUND_API });
    try {
      const file = await deps.readPublicFile({
        slug: decodedSegment(parts[3]),
        fileId: decodedSegment(parts[5]),
      });
      const stream = await file.openReadStream();
      reply
        .code(200)
        .header("content-type", file.type)
        .header("content-length", file.size)
        .header("x-content-type-options", "nosniff");
      return reply.send(stream.on("error", (error) => {
        reportUnexpectedError(request.raw, error);
        reply.raw.destroy();
      }));
    } catch (error) {
      reportUnexpectedError(request.raw, error);
      const status = errorStatus(error);
      return reply.code(status).send({ error: status === 500 ? FILE_READ_FAILURE : errorMessage(error, NOT_FOUND_FILE) });
    }
  }

  const eventShape = parts[2] === "events" && (parts.length === 4 || (parts.length === 5 && parts[4] === "ticket"));
  if (!eventShape) return fallThrough(deps, reply);

  const slug = decodedSegment(parts[3]);
  if (!slug) return reply.code(404).send({ error: NOT_FOUND_EVENT });

  try {
    if (parts.length === 4) {
      const projection = await events.loadPublicEvent(slug);
      if (!projection) return reply.code(404).send({ error: NOT_FOUND_EVENT });
      // 행사 대형 화면(/screen/<slug>)만 이 머리글을 붙인다: 지금 열려 있는지 콘솔이 알 수 있게 시각만 적는다.
      if (deps.boardRead && request.headers["x-eventouch-view"] === "board") deps.boardRead(slug);
      return reply.send(projection);
    }
    const ticket = await events.loadTicket(slug, bearerToken(request.headers.authorization));
    // An explicit Authorization header selects a specific credential. If it
    // is invalid, never replace its identity with the browser session's
    // participant. Session restoration applies only when no header was sent.
    if (!ticket && request.headers.authorization === undefined && deps.resolveSession) {
      // No session, or one that no longer fits, comes back as null. A read that fails goes to the 500 below: after
      // "no such ticket" the phone throws its ticket away and does not ask again, not even after a reload.
      const granted = await events.loadSessionTicket(slug, request.headers.cookie);
      if (granted) return reply.send(typeof granted === "object" && !Array.isArray(granted) ? { ...granted, serverTimeMs: Date.now() } : granted);
    }
    if (!ticket) return reply.code(404).send({ error: NOT_FOUND_TICKET });
    return reply.send(typeof ticket === "object" && !Array.isArray(ticket) ? { ...ticket, serverTimeMs: Date.now() } : ticket);
  } catch (error) {
    reportUnexpectedError(request.raw, error);
    return reply.code(errorStatus(error)).send({ error: deps.failureMessage(error, GENERIC_FAILURE) });
  }
}

export function buildPublicReadsApp(deps: PublicReadsDeps): FastifyInstance {
  const app = fastify({
    logger: false,
    frameworkErrors: (error, request, reply) => {
      // The framework callback is typed with unresolved generics, so the raw
      // request/reply narrow to the boundary's own concrete types here.
      const rawRequest = request as unknown as FastifyRequest;
      const rawReply = reply as unknown as FastifyReply;
      if (error.code === "FST_ERR_BAD_URL") return malformedUrl(deps, rawRequest, rawReply);
      reportUnexpectedError(rawRequest.raw, error);
      return rawReply.code(500).send({ error: GENERIC_FAILURE });
    },
  });

  app.addHook("onError", async (request, _reply, error) => reportUnexpectedError(request.raw, error));

  // Legacy parity: every /api/public response is uncacheable.
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get("/api/public", async (_request, reply) => fallThrough(deps, reply));
  app.get("/api/public/*", async (request, reply) => publicRead(deps, request, reply));
  return app;
}
