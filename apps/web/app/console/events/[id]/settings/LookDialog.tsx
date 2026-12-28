"use client";

// 화면 꾸미기(행사 설정 2번, 시안 19-3): 참가자 휴대폰과 행사장 TV를 한 창에서 고치고, 옆 그림이 바로 바뀐다.
// 「저장」은 바뀐 쪽만 저장해 바로 보이게 한다. 더 세밀한 것은 「자세한 설정」에 있다.

import { useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import { DEFAULT_HOME_STYLE, normalizeHomeImage } from "../../../../../lib/attendee-home";
import { tileOrder, type HomeTile } from "../../../../../lib/attendee-home-menus";
import { lowQuizContrast } from "../../../../../lib/quiz-answer";
import { ArrowDownIcon, ArrowUpIcon, ImageIcon } from "../../../console-ui/ConsoleIcons";
import { Seg } from "../../../console-ui/Seg";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepInput } from "../../../console-ui/StepParts";
import { eventFileUrl, uploadPicture, type EventFile } from "../event-files";
import LiveStyleEditor, { LiveStylePreview, parseStoredLiveStyle, type LiveStyleDraft, type StyleModule } from "../live/LiveStyleEditor";
import { friendlyError } from "../live-board/live-board-model";
import type { RunOutcome } from "../live-board/use-run-command";
import SetupPhone, { phoneDesign, type PhoneDesign } from "./SetupPhone";
import styles from "./setup.module.css";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : {});
type Side = "phone" | "tv";
type Swatch = { value: string; name: string };

const GROUNDS: Swatch[] = [{ value: "#F4F4F5", name: "연회색" }, { value: "#FFFFFF", name: "흰색" }, { value: "#FDEEE4", name: "살구색" }, { value: "#EAF0F7", name: "하늘색" }, { value: "#E4EFE7", name: "연두색" }];
const DARKS: Swatch[] = [{ value: "#1538BC", name: "파랑" }, { value: "#16181C", name: "검정" }, { value: "#0E4B3A", name: "짙은 초록" }, { value: "#5A1E7A", name: "보라" }, { value: "#8E351F", name: "벽돌색" }];
const INKS: Swatch[] = [{ value: "#FFFFFF", name: "흰색" }, { value: "#16181C", name: "검정" }, { value: "#FFE9A8", name: "연노랑" }];
const ACCENTS: Swatch[] = [{ value: "#F29A84", name: "산호색" }, { value: "#FFD166", name: "노랑" }, { value: "#9BE3C4", name: "민트" }, { value: "#B9C7FF", name: "연보라" }];
const ORIGINAL: Swatch = { value: "", name: "원래 색" };
const TILE_NAME: Record<HomeTile, string> = { qr: "모바일 티켓", guide: "행사 안내", notice: "공지사항", program: "프로그램" };

/** 휴대폰 쪽에서 고치는 값. image: undefined = 그대로, null = 뺌. */
type PhoneLook = { image: EventFile | null; solid: boolean; bannerColor: string; title: string; ground: string; tiles: HomeTile[] };

export default function LookDialog({ eventId, eventName, eventSlug, event, workspace, venue, canPhone, canTv, settling, send, onSaved, onClose }: {
  eventId: string; eventName: string; eventSlug: string; event: Loose; workspace: Loose; venue: string; canPhone: boolean; canTv: boolean; settling: boolean;
  send: (command: string, payload: Loose) => Promise<RunOutcome>; onSaved: (done: string) => void; onClose: () => void;
}) {
  const router = useRouter();
  // 창을 연 뒤에 다시 읽어도 고치던 값이 바뀌지 않게, 연 때의 값을 붙들고 있다.
  const [opened] = useState(() => ({ event, workspace }));
  const page = record(opened.workspace.pageExperience);
  const base = useMemo(() => phoneDesign(eventId, opened.event, opened.workspace, "draft"), [eventId, opened]);
  const baseImage = useMemo(() => {
    const image = normalizeHomeImage(Object.hasOwn(record(page.draft), "keyvisual") ? record(page.draft).keyvisual : record(opened.workspace.branding).keyvisual);
    return image?.fileId ? { fileId: image.fileId, name: image.name ?? "" } : null;
  }, [opened, page.draft]);
  const start: PhoneLook = useMemo(() => ({
    image: baseImage, solid: base.homeStyle.bannerKind !== "image", bannerColor: base.homeStyle.bannerColor.toUpperCase(), title: base.homeStyle.heroTitle?.trim() || eventName,
    ground: base.homeStyle.backgroundColor === DEFAULT_HOME_STYLE.backgroundColor ? "#FFFFFF" : base.homeStyle.backgroundColor.toUpperCase(), tiles: tileOrder(base.homeMenus.tiles),
  }), [base, baseImage, eventName]);
  const [side, setSide] = useState<Side>(canPhone ? "phone" : "tv");
  const [phone, setPhone] = useState(start);
  const [stored, setStored] = useState(() => withOldColors(parseStoredLiveStyle(opened.workspace.liveStyle), opened.workspace));
  const [tv, setTv] = useState<LiveStyleDraft>(stored.default);
  const [detail, setDetail] = useState<"" | "ask" | "tv">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  const phoneDirty = JSON.stringify(phone) !== JSON.stringify(start);
  const tvDirty = JSON.stringify(tv) !== JSON.stringify(stored.default);
  const dirty = phoneDirty || tvDirty;
  // 자세한 설정에서 고쳐 두고 참가자에게 아직 보이지 않은 꾸미기가 있으면 저장할 때 함께 나간다.
  const waiting = page.draft !== undefined && page.published !== undefined && JSON.stringify(page.draft) !== JSON.stringify(page.published);
  const change = (next: Partial<PhoneLook>) => { setError(""); setPhone((old) => ({ ...old, ...next })); };
  const paint = (next: Partial<LiveStyleDraft>) => { setError(""); setTv((old) => ({ ...old, ...next })); };

  const design: PhoneDesign = useMemo(() => ({
    ...base, image: phone.image ? eventFileUrl(eventId, phone.image.fileId) : baseImage ? null : base.image,
    homeStyle: { ...base.homeStyle, ...styleOf(phone, start, base) }, homeMenus: { ...base.homeMenus, tiles: phone.tiles },
  }), [base, baseImage, eventId, phone, start]);

  async function pick(file: File | undefined, done: (file: EventFile) => void, options: { max?: number; webp?: boolean } = {}) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try { done(await uploadPicture(eventId, file, options)); } catch (problem) { setError(problem instanceof Error ? problem.message : "사진을 올리지 못했습니다."); } finally { setBusy(false); }
  }

  async function savePhone(): Promise<string> {
    const draft = record(page.draft);
    const version = Number.isSafeInteger(page.draftVersion) ? Number(page.draftVersion) : 0;
    const shown = (key: string) => draft[key] !== false;
    const saved = await send("attendee.page.save", {
      accent: base.accent, intro: typeof draft.intro === "string" ? draft.intro : typeof record(opened.workspace.branding).tagline === "string" ? record(opened.workspace.branding).tagline : "",
      showAnnouncements: shown("showAnnouncements"), showSchedule: shown("showSchedule"), showVenue: shown("showVenue"), showPrograms: shown("showPrograms"),
      homeStyle: styleOf(phone, start, base), homeMenus: { order: base.homeMenus.order, hidden: base.homeMenus.hidden, programs: base.homeMenus.programs, tiles: phone.tiles },
      ...((phone.image?.fileId ?? "") === (start.image?.fileId ?? "") ? {} : phone.image ? { keyvisual: { fileId: phone.image.fileId } } : { clearKeyvisual: true }), expectedDraftVersion: version,
    });
    if (!saved.ok) return friendlyError(saved.status, saved.code, saved.status === 409 ? "그사이 다른 곳에서 바뀌었습니다. 닫았다가 다시 열어 주세요." : saved.message);
    const shownNow = await send("attendee.page.publish", { expectedDraftVersion: Number.isSafeInteger(saved.data.draftVersion) ? Number(saved.data.draftVersion) : version + 1 });
    return shownNow.ok ? "" : `저장했지만 참가자에게 아직 보이지 않습니다. ${friendlyError(shownNow.status, shownNow.code, shownNow.message)}`;
  }
  async function saveTv(): Promise<string> {
    const file = (value: LiveStyleDraft["logo"]) => (value ? { fileId: value.fileId } : null);
    const outcome = await send("live.style.save", {
      scope: "default", expectedRevision: stored.revision,
      style: { title: tv.title || null, guide: tv.guide || null, textColor: tv.textColor || null, bgColor: tv.bgColor || null, accentColor: tv.accentColor || null, cellShape: tv.cellShape || null, logo: file(tv.logo), bgImage: file(tv.bgImage) },
    });
    if (!outcome.ok) return outcome.code === "LIVE_STYLE_CHANGED" ? "그사이 다른 곳에서 바뀌었습니다. 닫았다가 다시 열어 주세요." : friendlyError(outcome.status, outcome.code, outcome.message);
    // 예전에 추첨이나 퀴즈에만 정해 둔 색은 이제 정하는 곳이 없다. 여기서 저장한 모습이 그대로 나오도록 함께 지운다.
    const { draw, quiz } = oldColors(opened.workspace);
    if (draw) await send("draw.style.save", { textColor: "", bgColor: "", bgImage: null });
    if (quiz) await send("quiz.config.save", { menuTitle: record(opened.workspace.quizConfig).menuTitle ?? "", textColor: "", bgColor: "" });
    const next = parseStoredLiveStyle(outcome.data.liveStyle);
    setStored(next);
    setTv(next.default);
    return "";
  }
  async function save() {
    if (saving.current) return;
    if (!dirty) { onClose(); return; }
    saving.current = true;
    setBusy(true);
    setError("");
    // 휴대폰이 저장된 뒤 TV에서 막히면, 휴대폰은 이미 바뀐 것이므로 TV 쪽만 남긴다.
    const problem = (tvDirty ? await saveTv() : "") || (phoneDirty ? await savePhone() : "");
    saving.current = false;
    setBusy(false);
    if (problem) { setError(problem); return; }
    onSaved("화면 꾸미기를 저장했습니다. 휴대폰과 TV에 바로 나옵니다.");
  }

  const detailPage = `/console/events/${encodeURIComponent(eventId)}/page`;
  const openDetail = () => { if (side === "phone") router.push(detailPage); else setDetail("tv"); };
  if (detail === "ask") {
    return <StepDialog stepKey="look-leave" small question="저장하지 않고 넘어갈까요?" sub="바꾼 내용은 저장되지 않습니다." onClose={onClose} secondary={{ label: "계속 고치기", onPress: () => setDetail("") }}
      primary={{ label: "넘어가기", onPress: () => { setPhone(start); setTv(stored.default); openDetail(); } }} />;
  }
  if (detail === "tv") {
    const modules = Array.isArray(workspace.modules) ? workspace.modules.map(record).flatMap((item): StyleModule[] => (typeof item.id === "string" && typeof item.title === "string" && typeof item.type === "string" ? [{ id: item.id, title: item.title, type: item.type }] : [])) : [];
    return (
      <StepDialog stepKey="look-tv" question="행사장 TV 자세한 설정" sub="이벤트마다 다르게 꾸미거나 제목과 안내 문구를 넣습니다." form={false} wide onBack={() => setDetail("")} onClose={onClose}>
        <LiveStyleEditor eventId={eventId} eventName={eventName} eventSlug={eventSlug} modules={modules} stored={parseStoredLiveStyle(workspace.liveStyle)} initialScope="default" disabled={settling} legacyNote={null} onSaved={() => onSaved("")} onClose={onClose} />
      </StepDialog>
    );
  }

  const file = (name: string, label: string, onPick: (picked: File | undefined) => void, after?: ReactNode, types = "image/png,image/jpeg,image/webp") => (
    <FilePick name={name} label={label} accept={types} disabled={busy} onPick={onPick}>{after}</FilePick>
  );
  const warn = side === "tv" && lowQuizContrast(tv.textColor, tv.bgColor);
  return (
    <StepDialog stepKey="look" question="화면 꾸미기" wide form={false} busy={busy || settling} error={error} quit={dirty ? QUIT_EDITING : null} onClose={onClose}
      link={{ label: "자세한 설정", onPress: () => { if (dirty) setDetail("ask"); else openDetail(); } }} secondary={{ label: "취소", onPress: onClose }} primary={{ label: "저장", disabled: !dirty, onPress: () => void save() }}>
      {canPhone && canTv ? (
        <div className={styles.sides}><Seg label="꾸밀 화면" value={side} onChange={setSide} options={[{ value: "phone", name: "참가자 휴대폰" }, { value: "tv", name: "행사장 TV" }]} /></div>
      ) : null}
      {side === "phone" ? (
        <div className={styles.look} data-side="phone">
          <div className={styles.lookFields}>
            <Field label="배너">
              {phone.solid ? <>
                <Swatches label="배너 색" items={DARKS} value={phone.bannerColor} onPick={(bannerColor) => change({ bannerColor })} />
                <div className={styles.buttons}><ProductButton type="button" variant="secondary" icon={<ImageIcon />} disabled={busy} onClick={() => change({ solid: false })}>사진으로 바꾸기</ProductButton></div>
              </> : <div className={styles.buttons}>
                {file("배너", phone.image ? "사진 바꾸기" : "사진 고르기", (picked) => void pick(picked, (image) => change({ image, solid: false }), { max: 600000, webp: true }),
                  <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => change({ solid: true })}>색으로 바꾸기</ProductButton>)}
              </div>}
            </Field>
            <Field label="배너 글"><StepInput label="배너 글" look="box" value={phone.title} maxLength={80} placeholder={eventName} onValue={(title) => change({ title })} /></Field>
            <Field label="배경색"><Swatches label="배경색" items={GROUNDS} value={phone.ground} onPick={(ground) => change({ ground })} /></Field>
            <Field label="메뉴 칸 순서">
              <ol className={styles.order} aria-label="메뉴 칸 순서">
                {phone.tiles.map((tile, index) => (
                  <li key={tile}>
                    <span>{TILE_NAME[tile]}</span>
                    <button type="button" aria-label={`${TILE_NAME[tile]} 위로`} disabled={busy || index === 0} onClick={() => change({ tiles: swap(phone.tiles, index, -1) })}><ArrowUpIcon /></button>
                    <button type="button" aria-label={`${TILE_NAME[tile]} 아래로`} disabled={busy || index === phone.tiles.length - 1} onClick={() => change({ tiles: swap(phone.tiles, index, 1) })}><ArrowDownIcon /></button>
                  </li>
                ))}
              </ol>
            </Field>
            {waiting ? <p className={styles.hint}>자세한 설정에서 고쳐 두고 참가자에게 보이지 않은 내용이 있습니다. 저장하면 함께 나갑니다.</p> : null}
          </div>
          <div className={styles.lookPreview}><SetupPhone design={design} eventName={eventName} event={event} workspace={workspace} venue={venue} width={232} label="참가자 휴대폰 미리보기" /></div>
        </div>
      ) : (
        <div className={styles.look} data-side="tv">
          <div className={styles.lookFields}>
            {(["logo", "bgImage"] as const).map((key) => (
              <Field key={key} label={key === "logo" ? "로고" : "배경 사진"}>
                {tv[key] ? <p className={styles.fileName}>{tv[key]?.name || "올린 사진"}</p> : null}
                <div className={styles.buttons}>
                  {file(key === "logo" ? "로고" : "배경", tv[key] ? "사진 바꾸기" : "사진 고르기", (picked) => void pick(picked, (image) => paint({ [key]: image })),
                    tv[key] ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => paint({ [key]: null })}>빼기</ProductButton> : null)}
                </div>
              </Field>
            ))}
            <Field label="배경색"><Swatches label="TV 배경색" items={[ORIGINAL, ...DARKS]} value={tv.bgColor.toUpperCase()} onPick={(bgColor) => paint({ bgColor: bgColor.toLowerCase() })} /></Field>
            <Field label="글자색"><Swatches label="TV 글자색" items={[ORIGINAL, ...INKS]} value={tv.textColor.toUpperCase()} onPick={(textColor) => paint({ textColor: textColor.toLowerCase() })} /></Field>
            <Field label="강조색"><Swatches label="TV 강조색" items={[ORIGINAL, ...ACCENTS]} value={tv.accentColor.toUpperCase()} onPick={(accentColor) => paint({ accentColor: accentColor.toLowerCase() })} /></Field>
            {warn ? <p className={styles.hint} role="status">글자색과 배경색이 비슷해 멀리서 읽기 어렵습니다.</p> : null}
          </div>
          <div className={styles.lookPreview}><LiveStylePreview eventId={eventId} eventName={eventName} eventDate={typeof event.date === "string" ? event.date : ""} eventSlug={eventSlug} scene="quiz" stored={stored} draft={tv} maxDisplayWidth={360} caption="퀴즈, 추첨, 투표에 모두 쓰입니다. 휴대폰의 퀴즈와 럭키번호도 같은 배경색이 됩니다." /></div>
        </div>
      )}
    </StepDialog>
  );
}

/** 화면 꾸미기가 생기기 전에 추첨·퀴즈에 따로 정해 둔 색. */
function oldColors(workspace: Loose): { draw: Loose | null; quiz: Loose | null } {
  const draw = record(workspace.drawStyle);
  const quiz = record(workspace.quizConfig);
  return { draw: draw.textColor || draw.bgColor || draw.bgImage ? draw : null, quiz: quiz.textColor || quiz.bgColor ? quiz : null };
}

/** 비어 있는 칸은 지금 TV에 나오는 예전 색에서 시작한다: 그림이 실제 화면과 다르지 않게. */
function withOldColors(stored: ReturnType<typeof parseStoredLiveStyle>, workspace: Loose): ReturnType<typeof parseStoredLiveStyle> {
  const { draw, quiz } = oldColors(workspace);
  const color = (key: "textColor" | "bgColor") => stored.default[key] || [quiz?.[key], draw?.[key]].map(String).find((value) => /^#[0-9a-f]{6}$/i.test(value))?.toLowerCase() || "";
  return { ...stored, default: { ...stored.default, textColor: color("textColor"), bgColor: color("bgColor") } };
}

/** 바뀐 값만 휴대폰 꾸미기에 얹는다: 자세한 설정에서 정한 다른 값(그라데이션, 글자 자리 …)은 그대로 둔다. */
function styleOf(phone: PhoneLook, start: PhoneLook, base: PhoneDesign) {
  return {
    ...(phone.title.trim() === start.title.trim() ? {} : { heroTitle: phone.title.trim() || null }),
    ...(phone.ground === start.ground ? {} : { backgroundColor: phone.ground }),
    ...(phone.solid === start.solid ? {} : { bannerKind: phone.solid ? "solid" as const : "image" as const }),
    ...(phone.bannerColor === start.bannerColor ? {} : { bannerColor: phone.bannerColor, ...(base.homeStyle.bannerKind === "gradient" ? { bannerKind: "solid" as const } : {}) }),
  };
}

function swap(tiles: HomeTile[], index: number, by: number): HomeTile[] {
  const next = [...tiles];
  [next[index], next[index + by]] = [next[index + by], next[index]];
  return next;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.field}><h3>{label}</h3>{children}</div>;
}

function Swatches({ label, items, value, onPick }: { label: string; items: Swatch[]; value: string; onPick: (value: string) => void }) {
  // 자세한 설정에서 고른 다른 색이면 그 색도 하나 더 보인다.
  const all = items.some((item) => item.value === value) || !value ? items : [...items, { value, name: "지금 색" }];
  return (
    <div className={styles.swatches} role="group" aria-label={label}>
      {all.map((item) => <button key={item.value || "original"} type="button" aria-label={item.name} title={item.name} aria-pressed={item.value === value} data-original={item.value ? undefined : ""} onClick={() => onPick(item.value)}><i style={item.value ? { background: item.value } : undefined} /></button>)}
    </div>
  );
}

function FilePick({ name, label, accept, disabled, onPick, children }: { name: string; label: string; accept: string; disabled: boolean; onPick: (file: File | undefined) => void; children?: ReactNode }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={field} type="file" className="sr-only" tabIndex={-1} aria-label={`${name} 사진 고르기`} accept={accept} disabled={disabled} onChange={(event) => { onPick(event.target.files?.[0]); event.target.value = ""; }} />
      <ProductButton type="button" variant="secondary" icon={<ImageIcon />} disabled={disabled} onClick={() => field.current?.click()}>{label}</ProductButton>
      {children}
    </>
  );
}
