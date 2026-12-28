// What this computer remembers about its own desk work (HD9). Several laptops share one server and often one
// login, so "my desk" and "what I just handled" can only be told apart here. Ids only: never a ticket, a name
// or a phone number. When storage is blocked the screen works as before, without the memory.
type Direction = "IN" | "OUT";
export type DeviceDesk = { as: Direction | ""; IN: string; OUT: string };
type DeskLike = { id: string; action?: string; mode?: string; open?: boolean };

const MAX_CHECKS = 300;
const deskKey = (eventId: string) => `eventouch:device-desk:${eventId}`;
const checksKey = (eventId: string) => `eventouch:device-checks:${eventId}`;

function read(key: string): unknown {
  try { return JSON.parse(window.localStorage.getItem(key) ?? "null"); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ }
}

export function readDeviceDesk(eventId: string): DeviceDesk {
  const raw = read(deskKey(eventId)) as Partial<DeviceDesk> | null;
  const id = (value: unknown) => (typeof value === "string" ? value : "");
  return { as: raw?.as === "IN" || raw?.as === "OUT" ? raw.as : "", IN: id(raw?.IN), OUT: id(raw?.OUT) };
}

export function rememberDeviceDesk(eventId: string, id: string, as: Direction) {
  write(deskKey(eventId), { ...readDeviceDesk(eventId), as, [as]: id });
}

// The running desk this computer uses for one direction: the one it used last, else the first of the same kind.
export function deskForDirection<T extends DeskLike>(desks: T[], as: Direction, remembered: string, mode?: string): T | undefined {
  const running = desks.filter((desk) => desk.open !== false && desk.action === as &&
    (mode === undefined || (desk.mode || "desk") === mode));
  return running.find((desk) => desk.id === remembered) ?? running[0];
}

export function readDeviceChecks(eventId: string): string[] {
  const raw = read(checksKey(eventId));
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
}

export function addDeviceCheck(eventId: string, checkId: string): string[] {
  const next = [checkId, ...readDeviceChecks(eventId).filter((item) => item !== checkId)].slice(0, MAX_CHECKS);
  write(checksKey(eventId), next);
  return next;
}
