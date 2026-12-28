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

// 받기 설정(owner 2026-12-28 시안 6-2: 이 기기에만 적용된다). sound = 찍을 때 소리, auto = 노트북 데스크에서도 결과를 스스로 넘긴다.
// auto를 켜지 않으면 데스크의 결과는 「다음 참가자」를 누를 때까지 남는다(HD1).
export type DevicePreferences = { sound: boolean; auto: boolean };
const PREFERENCES_KEY = "eventouch:device-receiving";

export function readDevicePreferences(): DevicePreferences {
  const raw = read(PREFERENCES_KEY) as Partial<DevicePreferences> | null;
  return { sound: raw?.sound !== false, auto: raw?.auto === true };
}

export function saveDevicePreferences(next: Partial<DevicePreferences>) {
  write(PREFERENCES_KEY, { ...readDevicePreferences(), ...next });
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
