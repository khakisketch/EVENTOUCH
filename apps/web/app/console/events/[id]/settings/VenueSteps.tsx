"use client";

// 행사장 정보(행사 설정 4번, 시안 19-1): 바꿀 줄을 누르면 그것만 묻고 바로 저장한다.

import { useState } from "react";
import type { VenueFields } from "../../../../../lib/attendee-screen-status";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepInput, StepLine, StepNote, StepTextarea } from "../../../console-ui/StepParts";
import { friendlyError } from "../live-board/live-board-model";
import type { RunOutcome } from "../live-board/use-run-command";
import { movedWords, overLatest } from "../moved-answer";
import PhotoPick from "./PhotoPick";
import { shortWords, venueCall, type Venue, type VenueKey } from "./setup-model";

const ASK: Record<VenueKey, { label: string; question: string; max: number; example: string }> = {
  name: { label: "장소 이름", question: "장소 이름을 적어 주세요", max: 100, example: "모아 컨벤션홀 3층 그랜드홀" },
  address: { label: "주소", question: "주소를 적어 주세요", max: 200, example: "서울시 모아구 컨벤션로 10" },
  directions: { label: "오시는 길", question: "오시는 길을 적어 주세요", max: 400, example: "모아역 3번 출구에서 걸어서 5분입니다." },
  contact: { label: "문의", question: "문의 연락처를 적어 주세요", max: 120, example: "02-000-0000" },
  description: { label: "안내 문구", question: "안내 문구를 적어 주세요", max: 400, example: "" },
  map: { label: "안내도", question: "안내도를 골라 주세요", max: 0, example: "" },
};

export default function VenueSteps({ eventId, venue, settling, send, onSaved, onClose }: {
  eventId: string; venue: Venue; settling: boolean; send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>; onSaved: () => void; onClose: () => void;
}) {
  /** seen = 질문을 연 때의 값. 그사이 다른 사람이 바꾼 것과 견준다. */
  const [work, setWork] = useState<{ key: VenueKey; draft: VenueFields; seen: VenueFields } | null>(null);
  const [kept, setKept] = useState<VenueFields | null>(null);
  const [changed, setChanged] = useState<VenueKey | "">("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const now: VenueFields = settling && kept ? kept : fieldsOf(venue);

  if (!work) {
    const line = (key: VenueKey, value: string) => <StepLine label={ASK[key].label} value={value || "없음"} changed={changed === key} disabled={settling} onPress={() => { setChanged(""); setError(""); setWork({ key, draft: now, seen: now }); }} />;
    return (
      <StepDialog stepKey="venue" question="행사장 정보" sub={venue.waiting && !settling ? "바꿀 것을 누르세요. 전에 고쳐 두고 참가자에게 보이지 않은 내용이 있어, 하나를 바꾸면 함께 나갑니다." : "바꿀 것을 누르세요."} error={error} onClose={onClose}>
        {line("name", now.name)}
        {line("address", now.address)}
        {line("directions", shortWords(now.directions))}
        {line("contact", now.contact)}
        {line("map", now.map ? "사진 1장" : "")}
        {/* 예전 화면에서 적어 둔 행사만 가진 칸이다. 비어 있으면 묻지 않는다. */}
        {venue.description.trim() || changed === "description" ? line("description", shortWords(now.description)) : null}
      </StepDialog>
    );
  }
  const { key, draft, seen } = work;
  const ask = ASK[key];
  const back = () => { setError(""); setWork(null); };
  const put = (next: Partial<VenueFields>) => { setError(""); setWork({ ...work, draft: { ...draft, ...next } }); };
  const same = JSON.stringify(draft) === JSON.stringify(seen);
  async function save() {
    if (busy) return;
    if (same) { back(); return; }
    const { next, moved } = overLatest(seen, draft, now);
    if (moved && !(moved === "map" && now.map?.image.fileId === draft.map?.image.fileId)) { setError(movedWords(moved === "map" ? "" : shortWords(now[moved]))); setWork({ key, draft, seen: now }); return; }
    // 응답을 놓친 저장이 이미 끝났으면 다시 보내지 않는다.
    if (JSON.stringify(next) === JSON.stringify(now)) { setChanged(key); back(); return; }
    setBusy(true);
    setError("");
    const call = venueCall(venue, next);
    const outcome = await send(call.command, call.payload);
    setBusy(false);
    if (!outcome.ok) { if (outcome.status === 409) onSaved(); setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    setKept(next);
    setChanged(key);
    setWork(null);
    onSaved();
  }
  return (
    <StepDialog stepKey={`venue-${key}`} question={ask.question} sub="바꾸면 참가자 휴대폰에도 바로 바뀝니다." quit={same ? null : QUIT_EDITING} busy={busy || settling} error={error} onBack={back} onClose={onClose}
      primary={{ label: "바꾸기", disabled: uploading, onPress: () => void save() }}>
      {key === "map" ? (
        <PhotoPick eventId={eventId} name="행사장 안내도" value={draft.map ? { fileId: draft.map.image.fileId, name: draft.map.image.name } : null} disabled={busy} onBusy={setUploading} onError={setError}
          onValue={(file) => put({ map: file ? { image: file, alt: "행사장 안내도" } : null })} />
      ) : key === "directions" || key === "description" ? <StepTextarea label={ask.label} value={draft[key]} maxLength={ask.max} rows={3} placeholder={ask.example} onValue={(value) => put({ [key]: value })} />
        : <StepInput label={ask.label} value={draft[key]} maxLength={ask.max} placeholder={ask.example} onValue={(value) => put({ [key]: value })} />}
      {key === "map" && !draft.map ? <StepNote>참가자 화면의 행사 안내에 나오는 약도나 층별 안내 그림입니다.</StepNote> : null}
    </StepDialog>
  );
}

function fieldsOf({ name, address, directions, contact, description, map }: VenueFields): VenueFields { return { name, address, directions, contact, description, map }; }
