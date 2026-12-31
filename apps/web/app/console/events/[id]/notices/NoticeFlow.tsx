"use client";

// 공지 하나의 흐름: 제목 → 내용 → 어느 화면에 띄울까요? → 나오고 있습니다 → 내리기. 고치기·고정·지우기도 같은 창에서 끝난다.
// 공지사항 화면과 행사 홈의 「새 공지 올리기」가 똑같이 이 순서로 묻는다(owner 2026-12-28).

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { noticeColorProblem } from "../../../../../lib/notice-color";
import { NAME_SLOT } from "../../../../../lib/notice-name";
import StepDialog, { QUIT_EDITING, type StepQuit } from "../../../console-ui/StepDialog";
import { StepChips, StepInput, StepLine, StepList } from "../../../console-ui/StepParts";
import NoticeColorPicker from "../NoticeColorPicker";
import editorStyles from "../content/rich-editor.module.css";
import { eventFileUrl, uploadPicture } from "../event-files";
import { friendlyError, type Step, type Target } from "../live-board/live-board-model";
import { movedWords, overLatest } from "../moved-answer";
import { useRunCommand } from "../live-board/use-run-command";
import LowerStep from "../to-screen/LowerStep";
import TvPreview, { screenSrc } from "../to-screen/TvPreview";
import WhereStep from "../to-screen/WhereStep";
import { MAIN_NAME, PHONES_NAME, displayTitle, onScreen, placeWords, quotedObject, tvState } from "../to-screen/to-screen-model";
import { useSettling } from "../to-screen/use-settling";
import { useStepRunner, type Tvs } from "../to-screen/use-tvs";
import styles from "../to-screen/to-screen.module.css";
import notes from "./notice-flow.module.css";
import {
  bodyProblem, cutTvs, firstWords, lowerPlaces, lowerSentence, lowerSteps, noticeShown, parseNotice, publishStep, saveStep, showSteps, shownTargetsOf,
  type Notice, type NoticeWords, type PhoneState,
} from "./notice-model";

// 글 쓰는 칸(Tiptap)은 무거워서 공지를 쓸 때만 읽는다. 제목을 적는 동안 미리 읽어 두고, 그래도 늦으면 같은 크기의 빈칸이 자리를 잡는다.
const loadEditor = () => import("../content/RichEditor");
const RichEditor = dynamic(loadEditor, {
  ssr: false,
  loading: () => <div className={`${editorStyles.shell} ${editorStyles.wait}`} role="status"><span className="sr-only">글 쓰는 칸을 여는 중입니다.</span></div>,
});

export type NoticeFlowAt =
  | { at: "write" }
  | { at: "where"; id: string; /** 방금 쓴 공지 */ fresh?: Notice; from?: "on"; tvId?: string }
  | { at: "on" | "edit" | "delete" | "hide" | "pin" | "newer"; id: string }
  | { at: "lower"; id: string; from?: "on" };

const QUIT_WRITING: StepQuit = { question: "그만 쓸까요?", sub: "적은 내용은 저장되지 않습니다.", stay: "계속 쓰기", leave: "그만 쓰기" };
const EMPTY: NoticeWords = { title: "", body: "", pinned: false, color: "", textColor: "" };

export default function NoticeFlow({ eventId, slug, flow, setFlow, notices, display, source, workspace, tvs, mainOn, phones, ended, canScreen, reload, onDone }: {
  eventId: string; slug: string; flow: NoticeFlowAt; setFlow: (flow: NoticeFlowAt | null) => void;
  notices: Notice[]; display: Record<string, unknown>; /** 다시 읽을 때마다 새로 만들어지는 값. */ source: object; workspace: Record<string, unknown>;
  tvs: Tvs; mainOn: boolean; phones: PhoneState; ended: boolean; /** TV에 띄울 권한이 있는지. */ canScreen: boolean; reload: () => void; /** 끝난 일을 화면에 한 줄로 알린다. */ onDone: (text: string) => void;
}) {
  const send = useRunCommand(eventId);
  const run = useStepRunner(eventId, tvs);
  const { settling, changed } = useSettling(source, reload, tvs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = useCallback((next: NoticeFlowAt | null) => { setError(""); setFlow(next); }, [setFlow]);
  const close = useCallback(() => go(null), [go]);
  const id = "id" in flow ? flow.id : "";
  const fresh = flow.at === "where" ? flow.fresh : undefined;
  const notice = notices.find((item) => item.id === id) ?? fresh ?? null;
  // 그사이 지워진 공지를 붙들고 있지 않는다.
  const gone = id !== "" && !notice;
  useEffect(() => { if (gone) setFlow(null); }, [gone, setFlow]);
  if (gone) return null;

  /** 명령을 차례로 보내고, 다 되면 next로 간다. */
  const act = async (steps: Step[], next: NoticeFlowAt | null, done = "") => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await run(steps);
      changed();
      if (!result.ok) { setError(result.message); return; }
      if (done) onDone(done);
      go(next);
    } finally { setBusy(false); }
  };

  if (flow.at === "write") {
    return (
      <WriteNotice eventId={eventId} onClose={close} onSave={async (words) => {
        const outcome = await send("notice.save", { title: words.title.trim(), body: words.body, pinned: false, color: "", textColor: "", published: false });
        if (!outcome.ok) return friendlyError(outcome.status, outcome.code, outcome.message);
        const saved = parseNotice(outcome.data.notice);
        changed();
        go(saved ? { at: "where", id: saved.id, fresh: saved } : null);
        return "";
      }} />
    );
  }
  if (!notice) return null;
  const shown = noticeShown(notice.id, display, tvs.list);

  if (flow.at === "where") {
    const known = notices.some((item) => item.id === notice.id);
    return (
      <WhereStep eventId={eventId} title={notice.title} fresh={Boolean(flow.fresh)} progress={flow.fresh ? 1 : undefined}
        phoneNote={phones === "early" ? "공지사항에 올라갑니다. 행사를 공개하면 보입니다" : "공지사항에 올라갑니다"} phoneFixed tv={canScreen} ended={ended} mainOn={mainOn} mainNow={displayTitle(display, workspace)} tvs={tvs} workspace={workspace}
        already={shownTargetsOf(notice, shown)} busy={busy || (settling && known)} error={error} canEditTvs={canScreen} startAt={flow.tvId}
        onLaunch={(targets: Target[]) => void act(showSteps(notice, targets, display, tvs.list), { at: "on", id: notice.id })}
        onLater={flow.fresh ? close : undefined} onBack={flow.from ? () => go({ at: "on", id: notice.id }) : undefined} onClose={close} />
    );
  }
  if (flow.at === "on") {
    const cut = cutTvs(shown);
    const names = [...(shown.main ? [MAIN_NAME] : []), ...shown.tvs.filter((item) => !cut.includes(item)).map((item) => item.name), ...(notice.published && phones === "open" ? [PHONES_NAME] : [])];
    const tv = shown.tvs.find((item) => tvState(item) === "on") ?? shown.tvs[0];
    const lit = onScreen(shown);
    return (
      <StepDialog stepKey="on" question={names.length ? "공지가 나오고 있습니다" : "공지를 올렸습니다"} sub={names.length ? undefined : "행사를 공개하면 참가자 휴대폰에 나옵니다."}
        busy={settling && !lit && !notice.published} onClose={close} primary={{ label: "확인", onPress: close }} link={{ label: lit ? "내리기" : "휴대폰에서 내리기", onPress: () => go(lit ? { at: "lower", id: notice.id, from: "on" } : { at: "hide", id: notice.id }) }}>
        {names.length ? <p className={styles.air}>{placeWords(names)}에 나오는 중</p> : null}
        {cut.length ? <p className={styles.air} data-off="">{placeWords(cut.map((item) => item.name))} 연결 끊김 · TV를 켜면 나옵니다</p> : null}
        {lit ? <TvPreview src={screenSrc(eventId, slug, tv?.id ?? null)} off={Boolean(tv && tvState(tv) !== "on")} />
          : <StepList label="올린 공지" items={[{ key: notice.id, title: notice.title, note: firstWords(notice.body, 120), hot: true }]} />}
      </StepDialog>
    );
  }
  if (flow.at === "edit") {
    return (
      <EditNotice eventId={eventId} notice={notice} settling={settling} onClose={close} onSave={async (next) => {
        const step = saveStep(notice, next);
        const outcome = await send(step.command, step.payload);
        if (outcome.ok) { changed(); return ""; }
        if (outcome.status === 409) changed();
        return friendlyError(outcome.status, outcome.code, outcome.message);
      }} />
    );
  }

  const keep = { label: "그대로 두기", onPress: () => (flow.at === "lower" && flow.from ? go({ at: "on", id: notice.id }) : close()) };
  const wait = busy || settling;
  if (flow.at === "lower") {
    return <LowerStep stepKey="lower" title={notice.title} places={lowerPlaces(notice, shown, display)} sub={lowerSentence(notice, shown, display)} note={notice.published ? "참가자 휴대폰의 공지사항에는 그대로 남습니다." : undefined} busy={wait} error={error} keep={keep} onClose={close}
      onLower={(only) => void act(lowerSteps(notice, display, tvs.list, only), only && flow.from ? { at: "on", id: notice.id } : null, `${quotedObject(notice.title)} ${only ? `${only.length}곳에서 ` : ""}내렸습니다.`)} />;
  }
  if (flow.at === "hide") {
    const names = shown.tvs.map((tv) => tv.name);
    return <StepDialog stepKey="hide" small question={`${quotedObject(notice.title)} 휴대폰에서 내릴까요?`} busy={wait} error={error} onClose={close} secondary={keep}
      sub={["참가자의 공지사항에서 사라집니다. 지워지지 않고 이 목록에 남습니다.", onScreen(shown) ? `${placeWords([...(shown.main ? [MAIN_NAME] : []), ...names])}에서도 내려갑니다.` : ""].filter(Boolean).join(" ")}
      primary={{ label: "내리기", onPress: () => void act([publishStep(notice, false)], null, `${quotedObject(notice.title)} 휴대폰에서 내렸습니다.`) }} />;
  }
  if (flow.at === "pin") {
    const pinned = !notice.pinned;
    return <StepDialog stepKey="pin" small question={pinned ? `${quotedObject(notice.title)} 맨 위에 고정할까요?` : `「${notice.title}」 고정을 풀까요?`} sub={pinned ? "참가자의 공지사항에서 늘 맨 위에 나옵니다." : "다른 공지처럼 올린 차례대로 나옵니다."} busy={wait} error={error} onClose={close} secondary={keep}
      primary={{ label: pinned ? "고정하기" : "고정 풀기", onPress: () => void act([saveStep(notice, { ...notice, pinned })], null, pinned ? `${quotedObject(notice.title)} 맨 위에 고정했습니다.` : `「${notice.title}」 고정을 풀었습니다.`) }} />;
  }
  if (flow.at === "newer") {
    return <StepDialog stepKey="newer" question="고친 글을 참가자에게 보일까요?" sub="지금은 고치기 전의 글이 나오고 있습니다." busy={wait} error={error} onClose={close} secondary={keep}
      primary={{ label: "고친 글 보이기", onPress: () => void act([publishStep(notice, true)], null, `${quotedObject(notice.title)} 고친 글로 바꿨습니다.`) }}>
      <StepList label="고친 글" items={[{ key: notice.id, title: notice.title, note: firstWords(notice.body, 200), hot: true }]} />
    </StepDialog>;
  }
  return <StepDialog stepKey="delete" small question={`${quotedObject(notice.title)} 삭제할까요?`} busy={wait} error={error} onClose={close} secondary={keep}
    sub={["삭제하면 되돌릴 수 없습니다.", notice.published || onScreen(shown) ? "지금 나오는 화면에서도 사라집니다." : ""].filter(Boolean).join(" ")}
    primary={{ label: "삭제", danger: true, onPress: () => void act([{ command: "notice.delete", payload: { id: notice.id } }], null, `${quotedObject(notice.title)} 삭제했습니다.`) }} />;
}

/** 제목과 내용 아래의 「이름」: 누르면 커서 자리에 [이름]이 들어가고, 참가자 휴대폰에서 저마다 자기 이름으로 바뀐다(lib/notice-name). */
function NameChip({ onPick }: { onPick: () => void }) {
  return (
    <div className={notes.name}>
      <p>누르면 보는 사람마다 자기 이름이 들어갑니다. TV에는 「참가자」로 나옵니다.</p>
      <StepChips label="보는 사람마다 바뀌는 자리 넣기" items={["이름"]} onPick={onPick} />
    </div>
  );
}

const TITLE_MAX = 100;
function TitleField({ value, placeholder, onValue }: { value: string; placeholder?: string; onValue: (value: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  /** 이름을 넣은 뒤 커서가 갈 곳. 글이 바뀌자마자 옮겨야 이어서 친 글자가 제자리에 들어간다. */
  const landing = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (landing.current === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(landing.current, landing.current);
    landing.current = null;
  });
  function putName() {
    const from = field.current?.selectionStart ?? value.length;
    const next = `${value.slice(0, from)}${NAME_SLOT}${value.slice(field.current?.selectionEnd ?? value.length)}`;
    if (next.length > TITLE_MAX) return;
    landing.current = from + NAME_SLOT.length;
    onValue(next);
  }
  return (
    <>
      <StepInput field={field} label="공지 제목" value={value} placeholder={placeholder} maxLength={TITLE_MAX} onValue={onValue} />
      <NameChip onPick={putName} />
    </>
  );
}

function BodyField({ eventId, value, onValue, onUploading }: { eventId: string; value: string; onValue: (value: string) => void; onUploading: (busy: boolean) => void }) {
  const insert = useRef<((words: string) => void) | null>(null);
  return (
    <>
      <span id="notice-body-label" className="sr-only">공지 내용</span>
      <RichEditor id="notice-body" labelledBy="notice-body-label" autoFocus value={value} onChange={onValue} imageSrc={(fileId) => eventFileUrl(eventId, fileId)}
        onBusy={onUploading} uploadImage={(file) => uploadPicture(eventId, file, { max: 600000, webp: true })} insert={insert} />
      <NameChip onPick={() => insert.current?.(NAME_SLOT)} />
    </>
  );
}

/** 제목 → 내용. 내용까지 답하면 저장하고(아직 아무 데도 안 나옴) 화면 고르기로 넘어간다. */
function WriteNotice({ eventId, onSave, onClose }: { eventId: string; onSave: (words: NoticeWords) => Promise<string>; onClose: () => void }) {
  const [words, setWords] = useState(EMPTY);
  const [step, setStep] = useState<"title" | "body">("title");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => { void loadEditor().catch(() => undefined); alive.current = true; return () => { alive.current = false; }; }, []);
  const quit = words.title.trim() || words.body.trim() ? QUIT_WRITING : null;
  if (step === "title") {
    return (
      <StepDialog stepKey="notice-title" question="공지 제목을 적어 주세요" progress={0.33} quit={quit} onClose={onClose} primary={{ label: "다음", disabled: !words.title.trim(), onPress: () => setStep("body") }}>
        <TitleField value={words.title} placeholder="점심 식사 안내" onValue={(title) => setWords({ ...words, title })} />
      </StepDialog>
    );
  }
  const long = bodyProblem(words.body);
  return (
    <StepDialog stepKey="notice-body" question="내용을 적어 주세요" sub={words.title.trim()} progress={0.66} quit={quit} busy={busy} error={error || long} form={false} onBack={() => { setError(""); setStep("title"); }} onClose={onClose}
      primary={{ label: "다음", disabled: !words.body.trim() || uploading || Boolean(long), onPress: () => void (async () => {
        setBusy(true);
        setError("");
        const problem = await onSave(words);
        if (alive.current) { setBusy(false); setError(problem); }
      })() }}>
      <BodyField eventId={eventId} value={words.body} onUploading={setUploading} onValue={(body) => { setError(""); setWords((now) => ({ ...now, body })); }} />
    </StepDialog>
  );
}

type EditKey = "title" | "body" | "color";
/** 「바꿀 것을 누르세요」 → 그 질문 하나만 다시 묻고 바로 저장한다. */
function EditNotice({ eventId, notice, settling, onSave, onClose }: { eventId: string; notice: Notice; settling: boolean; onSave: (next: NoticeWords) => Promise<string>; onClose: () => void }) {
  /** seen = 질문을 연 때의 글. 그사이 다른 사람이 고친 것과 견준다. */
  const [work, setWork] = useState<{ key: EditKey; words: NoticeWords; seen: NoticeWords } | null>(null);
  const [saved, setSaved] = useState<NoticeWords | null>(null);
  const [changedKey, setChangedKey] = useState<EditKey | "">("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  // 방금 저장한 값은 다시 읽어 올 때까지 그대로 보인다.
  const { title, body, pinned, color, textColor } = settling && saved ? saved : notice;
  const now: NoticeWords = { title, body, pinned, color, textColor };
  if (!work) {
    const line = (key: EditKey, label: string, value: string) => <StepLine label={label} value={value} changed={changedKey === key} disabled={busy} onPress={() => { setError(""); setChangedKey(""); setWork({ key, words: now, seen: now }); }} />;
    return (
      <StepDialog stepKey="edit" question={now.title} sub="바꿀 것을 누르세요." error={error} onClose={onClose}>
        {line("title", "제목", now.title)}
        {line("body", "내용", firstWords(now.body) || "없음")}
        {line("color", "휴대폰에 나오는 색", now.color || now.textColor ? "직접 고른 색" : "기본 색")}
      </StepDialog>
    );
  }
  const { key, words, seen } = work;
  const put = (next: Partial<NoticeWords>) => { setError(""); setWork((old) => (old ? { ...old, words: { ...old.words, ...next } } : old)); };
  const same = JSON.stringify(words) === JSON.stringify(seen);
  const problem = key === "color" ? noticeColorProblem(words.color, words.textColor) ?? "" : key === "body" ? bodyProblem(words.body) : "";
  const empty = key === "title" ? !words.title.trim() : key === "body" ? !words.body.trim() : false;
  return (
    <StepDialog stepKey={`edit-${key}`} question={key === "title" ? "공지 제목을 적어 주세요" : key === "body" ? "내용을 적어 주세요" : "공지 색을 골라 주세요"} form={key !== "body"}
      sub={notice.published ? "바꾸면 참가자 휴대폰에도 바로 바뀝니다." : undefined} quit={same ? null : QUIT_EDITING} busy={busy || settling} error={error || problem} onBack={() => { setError(""); setWork(null); }} onClose={onClose}
      primary={{ label: "바꾸기", disabled: empty || uploading || Boolean(problem), onPress: () => void (async () => {
        if (same) { setWork(null); return; }
        const { next, moved } = overLatest(seen, words, now);
        if (moved) { setError(movedWords(moved === "title" ? now.title : moved === "body" ? firstWords(now.body, 40) : "")); setWork({ ...work, seen: now }); return; }
        // 응답을 놓친 저장이 이미 끝났으면 다시 보내지 않는다.
        if (JSON.stringify(next) !== JSON.stringify(now)) {
          setBusy(true);
          setError("");
          const issue = await onSave(next);
          setBusy(false);
          if (issue) { setError(issue); return; }
        }
        setError("");
        setSaved(next);
        setChangedKey(key);
        setWork(null);
      })() }}>
      {key === "title" ? <TitleField value={words.title} onValue={(title) => put({ title })} />
        : key === "body" ? <BodyField eventId={eventId} value={words.body} onUploading={setUploading} onValue={(body) => put({ body })} />
          : <NoticeColorPicker color={words.color} textColor={words.textColor} title={words.title} body={words.body} disabled={busy} onChange={put} />}
    </StepDialog>
  );
}
