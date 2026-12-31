"use client";

// 일정(행사 설정 3번, 시안 19-2): 「일정 추가」는 이름 → 시간 → 장소 차례로 묻고 바로 넣는다. 넣은 일정은 줄을 눌러 하나씩 고친다.
// 새 일정은 바로 참가자 화면의 행사 안내에 나온다.

import { useMemo, useRef, useState } from "react";
import StepDialog, { QUIT_EDITING, QUIT_MAKING } from "../../../console-ui/StepDialog";
import { StepChoice, StepInput, StepLine, StepList, StepNote, StepTextarea, TimeRange } from "../../../console-ui/StepParts";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { friendlyError } from "../live-board/live-board-model";
import { movedWords, overLatest } from "../moved-answer";
import type { RunOutcome } from "../live-board/use-run-command";
import PhotoPick from "./PhotoPick";
import {
  addCall, byTime, clockWords, dayWords, editCall, parseBulk, rangeProblem, shortWords, timetableCall, usedPlaces,
  type Call, type FileRef, type ScheduleItem, type ScheduleWords,
} from "./setup-model";

type New = Pick<ScheduleWords, "title" | "date" | "start" | "end" | "place">;
type EditKey = "title" | "date" | "time" | "place" | "description" | "image" | "attachment";
type NewStep = "title" | "time" | "day" | "place" | "otherPlace";
type At =
  | { at: "list" } | { [K in NewStep]: { at: K; draft: New } }[NewStep] | { at: "added"; draft: New; id: string }
  | { at: "item"; id: string } | { at: "edit"; id: string; key: EditKey; draft: ScheduleWords; /** 질문을 연 때의 값. 그사이 다른 사람이 바꾼 것과 견준다. */ seen: ScheduleWords } | { at: "delete"; id: string }
  | { at: "bulk"; text: string; date: string } | { at: "bulkDay"; text: string; date: string } | { at: "timetable"; file: FileRef | null };

const ASK: Record<EditKey, string> = {
  title: "일정 이름을 적어 주세요", date: "언제 하나요?", time: "몇 시부터 몇 시까지인가요?", place: "어디에서 하나요?", description: "설명을 적어 주세요", image: "사진을 골라 주세요", attachment: "나눠 줄 파일을 골라 주세요",
};
const when = (item: New) => `${clockWords(item.start, item.end)}${item.place ? ` · ${item.place}` : ""}`;

export default function ScheduleSteps({ eventId, items, timetable, eventDate, eventStart, venueName, settling, send, onSaved, onClose }: {
  eventId: string; items: ScheduleItem[]; timetable: (FileRef & { alt: string }) | null; eventDate: string; eventStart: string; venueName: string; settling: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>; onSaved: () => void; onClose: () => void;
}) {
  const [at, setAt] = useState<At>({ at: "list" });
  const [changed, setChanged] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  // 이 창에서 방금 넣은 일정은 다시 읽어 오기 전에도 목록에 보인다.
  const [mine, setMine] = useState<(New & { id: string })[]>([]);
  const rows = useMemo(() => [...items, ...mine.filter((item) => !items.some((known) => known.id === item.id))].sort(byTime), [items, mine]);
  const places = useMemo(() => usedPlaces(items, venueName), [items, venueName]);
  const manyDays = new Set(rows.map((item) => item.date)).size > 1 || rows.some((item) => item.date !== eventDate);
  const last = useRef<New | null>(null);

  const go = (next: At) => { setError(""); setAt(next); };
  const list = () => go({ at: "list" });
  async function store(call: Call): Promise<Record<string, unknown> | null> {
    if (busy) return null;
    setBusy(true);
    setError("");
    const outcome = await send(call.command, call.payload);
    setBusy(false);
    if (outcome.ok) { onSaved(); return outcome.data; }
    if (outcome.status === 409) onSaved();
    setError(friendlyError(outcome.status, outcome.code, outcome.message));
    return null;
  }

  // 첫 일정은 행사 시작 시간부터, 다음 일정은 방금 넣은 일정이 끝나는 시간부터 시작한다.
  const blank = (): New => {
    const before = last.current ?? rows.filter((item) => item.date === eventDate).at(-1) ?? null;
    return { title: "", date: before?.date || eventDate, start: before?.end ?? eventStart, end: "", place: "" };
  };
  async function add(draft: New) {
    const data = await store(addCall(draft));
    if (!data) return;
    const saved = data.program as { id?: unknown } | undefined;
    const id = typeof saved?.id === "string" ? saved.id : "";
    last.current = draft;
    if (id) setMine((old) => [...old, { ...draft, title: draft.title.trim(), place: draft.place.trim(), id }]);
    go({ at: "added", draft, id });
  }

  if (at.at === "list") {
    return (
      <StepDialog stepKey="schedule" question="일정" sub={rows.length ? "고칠 일정을 누르세요." : "일정을 넣으면 참가자 화면의 행사 안내에 바로 나옵니다."} error={error} onClose={onClose}
        primary={{ label: "일정 추가", onPress: () => { setChanged(""); go({ at: "title", draft: blank() }); } }} link={{ label: "여러 개 한꺼번에 넣기", onPress: () => go({ at: "bulk", text: "", date: eventDate }) }}>
        {rows.map((item) => (
          <StepLine key={item.id} label={`${manyDays ? `${dayWords(item.date)} ` : ""}${when(item)}${"waiting" in item && item.waiting ? " · 고친 글은 아직 안 나옴" : "published" in item && !item.published ? " · 참가자에게 안 보임" : ""}`} value={item.title}
            changed={changed === item.id} onPress={() => { setChanged(""); go({ at: "item", id: item.id }); }} />
        ))}
        <StepLine label="시간표 사진 (일정 대신 그림 한 장으로도 보일 수 있습니다)" value={timetable ? "사진 1장" : "없음"} changed={changed === "timetable"} disabled={settling} onPress={() => { setChanged(""); go({ at: "timetable", file: timetable }); }} />
      </StepDialog>
    );
  }

  // ---- 새 일정 ----
  if (at.at === "title" || at.at === "time" || at.at === "day" || at.at === "place" || at.at === "otherPlace") {
    const { draft } = at;
    const step = at.at;
    const put = (next: Partial<New>) => { setError(""); setAt({ at: step, draft: { ...draft, ...next } }); };
    const quit = draft.title.trim() ? QUIT_MAKING : null;
    if (step === "title") {
      return <StepDialog stepKey="new-title" question="어떤 일정인가요?" progress={0.33} quit={quit} onBack={list} onClose={onClose} primary={{ label: "다음", disabled: !draft.title.trim(), onPress: () => go({ at: "time", draft }) }}>
        <StepInput label="일정 이름" value={draft.title} placeholder="경품 추첨" onValue={(title) => put({ title })} />
      </StepDialog>;
    }
    if (step === "time") {
      const problem = rangeProblem(draft.start, draft.end);
      return <StepDialog stepKey="new-time" question="언제 하나요?" sub={dayWords(draft.date)} progress={0.66} quit={quit} error={draft.start && draft.end ? problem : ""} onBack={() => go({ at: "title", draft })} onClose={onClose}
        primary={{ label: "다음", disabled: Boolean(problem), onPress: () => go({ at: "place", draft }) }} link={{ label: "다른 날짜로 바꾸기", onPress: () => go({ at: "day", draft }) }}>
        <TimeRange start={draft.start} end={draft.end} onValue={put} />
      </StepDialog>;
    }
    if (step === "day") {
      return <StepDialog stepKey="new-day" question="며칠에 하나요?" progress={0.66} quit={quit} onBack={() => go({ at: "time", draft })} onClose={onClose} primary={{ label: "다음", disabled: !dayWords(draft.date), onPress: () => go({ at: "time", draft }) }}>
        <StepInput label="일정 날짜" type="date" look="row" value={draft.date} onValue={(date) => put({ date })} />
        {dayWords(draft.date) ? <StepNote>{dayWords(draft.date, true)}</StepNote> : null}
      </StepDialog>;
    }
    if (step === "place" && places.length) {
      return <StepDialog stepKey="new-place" question="어디에서 하나요?" progress={1} quit={quit} busy={busy} error={error} onBack={() => go({ at: "time", draft })} onClose={onClose}>
        {places.map((item) => <StepChoice key={item.place} title={item.place} note={item.count ? `일정 ${item.count}개에서 쓰는 곳` : "행사장 정보에 적은 곳"} disabled={busy} onPress={() => void add({ ...draft, place: item.place })} />)}
        <StepChoice title="다른 곳" note="직접 적습니다" go disabled={busy} onPress={() => go({ at: "otherPlace", draft })} />
      </StepDialog>;
    }
    return <StepDialog stepKey="new-other-place" question="어디에서 하나요?" progress={1} quit={quit} busy={busy} error={error} onBack={() => go({ at: places.length ? "place" : "time", draft })} onClose={onClose}
      primary={{ label: "일정 넣기", disabled: !draft.place.trim(), onPress: () => void add(draft) }} link={{ label: "장소 없이 넣기", onPress: () => void add({ ...draft, place: "" }) }}>
      <StepInput label="장소" value={draft.place} maxLength={160} placeholder="3층 그랜드홀" onValue={(place) => put({ place })} />
    </StepDialog>;
  }
  if (at.at === "added") {
    const day = rows.filter((item) => item.date === at.draft.date);
    const index = day.findIndex((item) => item.id === at.id);
    const near = index < 0 ? day.slice(-3) : day.slice(Math.max(0, Math.min(index - 1, day.length - 3)), Math.max(3, index + 2));
    return (
      <StepDialog stepKey="new-done" question="일정을 넣었습니다" sub="참가자 화면의 행사 안내에 나옵니다." error={error} onClose={onClose} secondary={{ label: "끝내기", onPress: list }} primary={{ label: "하나 더 넣기", onPress: () => go({ at: "title", draft: blank() }) }}
        link={items.some((item) => item.id === at.id) ? { label: "설명이나 사진 넣기", onPress: () => go({ at: "item", id: at.id }) } : undefined}>
        <StepList label="일정" items={near.map((item) => ({ key: item.id, title: item.title, note: when(item), hot: item.id === at.id }))} />
      </StepDialog>
    );
  }

  // ---- 여러 개 한꺼번에 ----
  if (at.at === "bulkDay") {
    return <StepDialog stepKey="bulk-day" question="며칠의 일정인가요?" quit={at.text.trim() ? QUIT_MAKING : null} onBack={() => go({ ...at, at: "bulk" })} onClose={onClose} primary={{ label: "다음", disabled: !dayWords(at.date), onPress: () => go({ ...at, at: "bulk" }) }}>
      <StepInput label="일정 날짜" type="date" look="row" value={at.date} onValue={(date) => setAt({ ...at, date })} />
    </StepDialog>;
  }
  if (at.at === "bulk") {
    const parsed = parseBulk(at.text);
    const addAll = async () => {
      setBusy(true);
      setError("");
      const rest = [...parsed.items];
      let problem = "";
      while (rest.length) {
        const { title, start, end, place } = rest[0];
        const draft = { title, start, end, place, date: at.date };
        const call = addCall(draft);
        const outcome = await send(call.command, call.payload);
        if (!outcome.ok) { problem = `「${title}」부터 넣지 못했습니다. ${friendlyError(outcome.status, outcome.code, outcome.message)}`; break; }
        const id = (outcome.data.program as { id?: unknown } | undefined)?.id;
        if (typeof id === "string") setMine((old) => [...old, { ...draft, id }]);
        rest.shift();
      }
      setBusy(false);
      onSaved();
      // 이미 넣은 줄은 지우고 남은 줄만 칸에 둔다: 한 번 더 눌러도 두 번 들어가지 않는다.
      if (problem) { setAt({ ...at, text: rest.map((item) => item.raw).join("\n") }); setError(problem); } else list();
    };
    return (
      <StepDialog stepKey="bulk" question="일정을 한 줄에 하나씩 적어 주세요" sub={<>{dayWords(at.date)} · 「09:00-10:00 제목 | 장소」처럼 적습니다. 엑셀에서 복사해 붙여도 됩니다.</>} form={false} quit={at.text.trim() ? QUIT_MAKING : null} busy={busy} error={error || parsed.problems.slice(0, 3).join(" ")} onBack={list} onClose={onClose}
        primary={{ label: parsed.items.length ? `일정 ${parsed.items.length}개 넣기` : "일정 넣기", disabled: !parsed.items.length || parsed.problems.length > 0, onPress: () => void addAll() }} link={{ label: "다른 날짜로 바꾸기", onPress: () => go({ ...at, at: "bulkDay" }) }}>
        <StepTextarea label="일정 여러 개" value={at.text} maxLength={20000} rows={6} disabled={busy} placeholder={"09:00-09:30 등록 | 로비\n09:30-10:20 오프닝 & 키노트 | 그랜드홀"} onValue={(text) => { setError(""); setAt({ ...at, text }); }} />
      </StepDialog>
    );
  }
  if (at.at === "timetable") {
    const same = (at.file?.fileId ?? "") === (timetable?.fileId ?? "");
    return (
      <StepDialog stepKey="timetable" question="시간표 사진을 골라 주세요" sub="참가자 화면의 행사 안내에 그림 그대로 나옵니다." quit={same ? null : QUIT_EDITING} busy={busy || settling} error={error} onBack={list} onClose={onClose}
        primary={{ label: "바꾸기", disabled: uploading || same, onPress: () => void (async () => { if (await store(timetableCall(at.file, timetable))) { setChanged("timetable"); list(); } })() }}>
        <PhotoPick eventId={eventId} name="시간표" value={at.file} disabled={busy} onBusy={setUploading} onError={setError} onValue={(file) => { setError(""); setAt({ at: "timetable", file }); }} />
      </StepDialog>
    );
  }

  // ---- 넣은 일정 하나 ----
  const item = items.find((entry) => entry.id === at.id);
  if (!item) {
    // 방금 넣은 일정이면 곧 읽힌다. 그사이 다른 곳에서 지웠으면 목록으로 돌아간다.
    const fresh = mine.some((entry) => entry.id === at.id) && settling;
    return <StepDialog stepKey="gone" small question={fresh ? "일정을 불러오고 있습니다" : "이 일정은 이미 지워졌습니다"} onClose={onClose} primary={{ label: "목록으로", onPress: list }} />;
  }
  if (at.at === "delete") {
    return <StepDialog stepKey="item-delete" small question={`「${item.title}」${eulParticle(item.title)} 지울까요?`} sub="참가자 화면에서도 바로 사라집니다. 되돌릴 수 없습니다." busy={busy || settling} error={error} onClose={onClose} secondary={{ label: "그대로 두기", onPress: () => go({ at: "item", id: item.id }) }}
      primary={{ label: "지우기", danger: true, onPress: () => void (async () => { if (await store({ command: "program.delete", payload: { id: item.id } })) { setMine((old) => old.filter((entry) => entry.id !== item.id)); list(); } })() }} />;
  }
  const words: ScheduleWords = { title: item.title, date: item.date, start: item.start, end: item.end, place: item.place, description: item.description, attachment: item.attachment, image: item.image };
  if (at.at === "item") {
    const line = (key: EditKey, label: string, value: string) => <StepLine label={label} value={value || "없음"} changed={changed === `${item.id}:${key}`} disabled={busy || settling} onPress={() => { setChanged(""); go({ at: "edit", id: item.id, key, draft: words, seen: words }); }} />;
    return (
      <StepDialog stepKey={`item-${item.id}`} question={item.title} sub={item.published && !item.waiting ? "바꿀 것을 누르세요." : "바꿀 것을 누르세요. 바꾸면 여기 적힌 내용이 참가자에게 바로 보입니다."} error={error} onBack={list} onClose={onClose}
        primary={item.published && !item.waiting ? undefined : { label: "참가자에게 보이기", onPress: () => void (async () => { if (await store(editCall(item, words))) { setChanged(item.id); list(); } })() }}
        link={{ label: "이 일정 지우기", onPress: () => go({ at: "delete", id: item.id }) }}>
        {line("title", "이름", item.title)}
        {line("date", "날짜", dayWords(item.date, true))}
        {line("time", "시간", clockWords(item.start, item.end))}
        {line("place", "장소", item.place)}
        {line("description", "설명", shortWords(item.description))}
        {line("image", "사진", item.image ? "사진 1장" : "")}
        {line("attachment", "나눠 줄 파일 (PDF)", item.attachment ? item.attachment.name || "파일 1개" : "")}
      </StepDialog>
    );
  }
  const { key, draft, seen } = at;
  const put = (next: Partial<ScheduleWords>) => { setError(""); setAt({ ...at, draft: { ...draft, ...next } }); };
  const back = () => go({ at: "item", id: item.id });
  const same = JSON.stringify(draft) === JSON.stringify(seen);
  const problem = key === "time" ? rangeProblem(draft.start, draft.end) : "";
  const missing = key === "title" ? !draft.title.trim() : key === "date" ? !dayWords(draft.date) : Boolean(problem);
  const save = async (mine: ScheduleWords) => {
    const { next, moved } = overLatest(seen, mine, words);
    // 응답을 놓친 저장이 이미 넣은 같은 파일은 바뀐 것이 아니다.
    const sameFile = (moved === "image" || moved === "attachment") && words[moved]?.fileId === mine[moved]?.fileId;
    if (moved && !sameFile) {
      const theirs = moved === "date" ? dayWords(words.date, true) : moved === "start" || moved === "end" ? clockWords(words.start, words.end) : moved === "image" || moved === "attachment" ? "" : shortWords(words[moved]);
      setError(movedWords(theirs));
      setAt({ ...at, draft: mine, seen: words });
      return;
    }
    // 응답을 놓친 저장이 이미 끝났으면 다시 보내지 않는다.
    if (JSON.stringify(next) === JSON.stringify(words)) { if (!same) setChanged(`${item.id}:${key}`); back(); return; }
    if (await store(editCall(item, next))) { setChanged(`${item.id}:${key}`); back(); }
  };
  return (
    <StepDialog stepKey={`edit-${key}`} question={ASK[key]} sub={item.title} quit={same ? null : QUIT_EDITING} busy={busy || settling} error={error || (same ? "" : problem)} onBack={back} onClose={onClose} primary={{ label: "바꾸기", disabled: missing || uploading, onPress: () => void save(draft) }}>
      {key === "title" ? <StepInput label="일정 이름" value={draft.title} onValue={(title) => put({ title })} />
        : key === "date" ? <><StepInput label="일정 날짜" type="date" look="row" value={draft.date} onValue={(date) => put({ date })} />{dayWords(draft.date) ? <StepNote>{dayWords(draft.date, true)}</StepNote> : null}</>
          : key === "time" ? <TimeRange start={draft.start} end={draft.end} onValue={put} />
            : key === "place" ? <>
              <StepInput label="장소" value={draft.place} maxLength={160} onValue={(place) => put({ place })} />
              {places.filter((entry) => entry.place !== item.place).slice(0, 4).map((entry) => <StepChoice key={entry.place} flat title={entry.place} note={entry.count ? `일정 ${entry.count}개에서 쓰는 곳` : "행사장 정보에 적은 곳"} disabled={busy} onPress={() => void save({ ...draft, place: entry.place })} />)}
            </>
              : key === "description" ? <StepTextarea label="일정 설명" value={draft.description} maxLength={4000} rows={4} onValue={(description) => put({ description })} />
                : key === "image" ? <PhotoPick eventId={eventId} name="일정 사진" value={draft.image} disabled={busy} onBusy={setUploading} onError={setError} onValue={(file) => put({ image: file ? { ...file, alt: `${item.title} 사진` } : null })} />
                  : <PhotoPick eventId={eventId} name="나눠 줄" pdf value={draft.attachment} disabled={busy} onBusy={setUploading} onError={setError} onValue={(file) => put({ attachment: file })} />}
    </StepDialog>
  );
}
