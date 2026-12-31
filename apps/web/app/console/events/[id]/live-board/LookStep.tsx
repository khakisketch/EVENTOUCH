"use client";

// 이벤트 하나의 「화면 꾸미기」(owner 2026-12-29: 룰렛의 배경·돌림판·글자와 다른 이벤트의 화면도 고칠 수 있게).
// 왼쪽에서 고르면 오른쪽 그림이 바로 바뀌고, 저장하면 그 이벤트가 나오는 TV에(룰렛은 참가자 휴대폰에도) 쓰인다. 고르지 않은 것은 원래 모습이다.
// 배경은 하나다: 색을 고르면 사진이 빠지고, 사진을 고르면 색이 빠진다. 배경에서 읽히지 않는 글자색은 내놓지 않는다.

import { useMemo, useRef, useState } from "react";
import { contrastRatio } from "../../../../../lib/attendee-home";
import { APART, FILM, ORIGINAL, READS, inkOver, parseLiveStyle, resolveLiveStyle, sceneAccent, sceneInk, type LiveStyleFields, type SceneKind } from "../../../../../lib/live-style";
import { CARD, WHEEL, wheelLook, wheelScreen } from "../../../../../lib/wheel-look";
import home from "../../../../event/[slug]/home/home.module.css";
import RouletteCard from "../../../../event/[slug]/home/RouletteCard";
import AttendeeSurface from "../../../../event/[slug]/ui/AttendeeSurface";
import AttendeeTopBar from "../../../../event/[slug]/ui/AttendeeTopBar";
import ProductButton from "../../../../ui/ProductButton";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepInput } from "../../../console-ui/StepParts";
import { uploadPicture } from "../event-files";
import { LiveStylePreview } from "../live/LiveStyleEditor";
import { EMPTY_LOOK, lookPatch, oldLook, parseStoredLiveStyle, publicLook, sameLook, type LiveStyleDraft } from "../live/look-model";
import { Field, FilePick, RAINBOW, Swatches, type Swatch } from "../look-parts";
import look from "../look-parts.module.css";
import { friendlyError, wheelOf, type BoardCard, type BoardSource, type LookTarget } from "./live-board-model";
import type { RunOutcome } from "./use-run-command";

const GROUNDS: Swatch[] = [{ value: "#1538bc", name: "파랑" }, { value: "#16181c", name: "검정" }, { value: "#0e4b3a", name: "짙은 초록" }, { value: "#5a1e7a", name: "보라" }, { value: "#8e351f", name: "벽돌색" }, { value: "#ffffff", name: "흰색" }, { value: "#ffd6e2", name: "분홍" }, { value: "#ffe14d", name: "노랑" }];
const WHEEL_GROUNDS: Swatch[] = [{ value: "#ffd6e2", name: "분홍" }, { value: "#cde7ff", name: "하늘색" }, { value: "#d9f2d0", name: "연두색" }, { value: "#ffffff", name: "흰색" }, { value: "#14234b", name: "남색" }, { value: "#5a1e7a", name: "보라" }, { value: "#16181c", name: "검정" }];
const INKS: Swatch[] = [{ value: "#ffffff", name: "흰색" }, { value: "#ffe9a8", name: "연노랑" }, { value: "#16181c", name: "검정" }, { value: "#14234b", name: "남색" }, { value: "#8e351f", name: "벽돌색" }];
const ACCENTS: Swatch[] = [{ value: "#f29a84", name: "산호색" }, { value: "#ffd166", name: "노랑" }, { value: "#9be3c4", name: "민트" }, { value: "#b9c7ff", name: "연보라" }, { value: "#c7441c", name: "주황" }, { value: "#0e6b4a", name: "초록" }, { value: "#1538bc", name: "파랑" }, { value: "#6b2c91", name: "보라" }];
/** 돌림판 칸을 차례로 칠할 색. */
const WHEELS: Array<{ name: string; colors: string[] }> = [{ name: "빨강", colors: ["#c2272d", "#fff4e6"] }, { name: "초록", colors: ["#1f6b4a", "#cfe9d8"] }, { name: "보라", colors: ["#5a1e7a", "#e9d8f5"] }, { name: "검정과 금색", colors: ["#16181c", "#e9c46a"] }, { name: "여러 색", colors: ["#e2553d", "#f2b233", "#2f8f6b", "#3569c8"] }];
const CUSTOM = "custom";

/** 나란히 놓으면 같은 색으로 보이는지. 색이 아닌 것(사진)은 무엇과도 다르다. */
const alike = (a: string, b: string) => {
  const parts = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)) : null);
  const [x, y] = [parts(a), parts(b)];
  return x !== null && y !== null && x.reduce((sum, value, index) => sum + Math.abs(value - y[index]), 0) < 32;
};
const wheelPaint = (colors: string[]) => {
  const slices = colors.length > 2 ? colors : [...colors, ...colors, ...colors];
  const step = 100 / slices.length;
  return `conic-gradient(${slices.map((color, index) => `${color} ${index * step}% ${(index + 1) * step}%`).join(", ")})`;
};

export default function LookStep({ eventId, eventName, eventDate, eventSlug, card, target, source, workspace, settling, send, onStale, onSaved, onClose }: {
  eventId: string; eventName: string; eventDate: string; eventSlug: string; card: BoardCard; target: LookTarget; source: BoardSource; workspace: Record<string, unknown>; settling: boolean;
  send: (command: string, payload: Record<string, unknown>) => Promise<RunOutcome>;
  /** 저장된 꾸미기가 그사이 바뀌었으면 다시 읽는다. */ onStale: () => void; onSaved: () => void; onClose: () => void;
}) {
  const now = useMemo(() => parseStoredLiveStyle(workspace.liveStyle), [workspace.liveStyle]);
  // 창을 연 뒤에 다시 읽어도 고치던 값이 바뀌지 않게, 연 때의 값을 붙들고 있다.
  const [start] = useState(() => now.programs[target.id] ?? EMPTY_LOOK);
  const [draft, setDraft] = useState(start);
  const [custom, setCustom] = useState(() => start.wheelColors !== null && !WHEELS.some((item) => item.colors.join() === start.wheelColors?.join()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);

  const wheel = target.scene.type === "roulette" ? wheelOf(card, source) : null;
  const kind: SceneKind = target.scene.type === "draw" || target.scene.type === "quiz" ? target.scene.type : "other";
  const files = `/api/events/${encodeURIComponent(eventId)}/files`;
  const old = useMemo(() => oldLook(workspace, files), [workspace, files]);
  /** 고른 값을 실제 화면과 같은 규칙으로 읽는다: plain은 이 이벤트에 아무것도 고르지 않았을 때, shown은 지금 고른 대로. */
  const read = (values: LiveStyleDraft) => {
    const view = parseLiveStyle(eventSlug, { default: publicLook(now.default), programs: { [target.id]: publicLook(values) } }, files);
    return { view, plain: resolveLiveStyle(view, { kind, moduleId: null }, old), shown: resolveLiveStyle(view, { kind, moduleId: target.id }, old) };
  };
  const ground = (style: LiveStyleFields) => (style.bgImage ? FILM : style.bgColor || (wheel ? CARD : ORIGINAL[kind].ground));
  const { view, plain, shown: tv } = read(draft);
  const own = wheel ? view?.programs[target.id] ?? tv : tv;
  const under = ground(own);
  const phone = wheel ? wheelLook(view, wheel.id) : null;
  const inks = INKS.filter((ink) => contrastRatio(ink.value, under) >= READS);
  const accents = ACCENTS.filter((accent) => contrastRatio(accent.value, under) >= APART);

  const paint = (next: Partial<LiveStyleDraft>) => {
    setError("");
    setDraft((before) => {
      const changed = { ...before, ...next };
      if (next.bgColor === undefined && next.bgImage === undefined) return changed;
      // 새 배경에서 읽히지 않게 된 글자색과 강조색은 스스로 맞추는 색으로 돌아간다.
      const { view: seen, shown } = read(changed);
      const base = ground(wheel ? seen?.programs[target.id] ?? shown : shown);
      return { ...changed, textColor: changed.textColor && contrastRatio(changed.textColor, base) < READS ? "" : changed.textColor, accentColor: changed.accentColor && contrastRatio(changed.accentColor, base) < APART ? "" : changed.accentColor };
    });
  };
  const paintWheel = (value: string) => {
    setCustom(value === CUSTOM);
    paint({ wheelColors: value === CUSTOM ? (draft.wheelColors ?? WHEEL).slice(0, 2) : value ? value.split(",") : null });
  };
  const dirty = !sameLook({ ...draft, title: draft.title.trim(), guide: draft.guide.trim(), button: draft.button.trim() }, start);

  async function pickPhoto(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try { const bgImage = await uploadPicture(eventId, file); paint({ bgImage, bgColor: "" }); } catch (problem) { setError(problem instanceof Error ? problem.message : "사진을 올리지 못했습니다."); } finally { setBusy(false); }
  }
  async function save() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    const outcome = await send("live.style.save", { scope: "program", moduleId: target.id, expectedRevision: now.revision, style: lookPatch(draft, wheel !== null) });
    saving.current = false;
    setBusy(false);
    if (outcome.ok) { onSaved(); return; }
    if (outcome.code === "LIVE_STYLE_CHANGED") { onStale(); setError("그사이 다른 곳에서 화면 꾸미기를 저장했습니다. 저장을 한 번 더 눌러 주세요."); return; }
    setError(friendlyError(outcome.status, outcome.code, outcome.message));
  }

  /** 맨 앞은 아무것도 고르지 않은 원래 색이다. 그것과 눈으로 구별되지 않는 보기는 빼되, 이미 고른 색은 남긴다. */
  const choices = (original: string, items: Swatch[], value: string): Swatch[] => [{ value: "", name: "원래대로", show: original }, ...items.filter((item) => item.value === value || !alike(item.value, original))];
  const plainGround = wheel ? CARD : plain.bgImage ? `url("${plain.bgImage}") center / cover` : plain.bgColor || ORIGINAL[kind].ground;
  const plainInk = wheel ? (own.bgImage ? "#ffffff" : inkOver("", under)) : sceneInk({ ...tv, textColor: draft.bgImage ? "" : plain.textColor }, kind);
  const wheelValue = custom ? CUSTOM : draft.wheelColors?.join() ?? "";
  const words = (key: "title" | "guide" | "button", label: string, maxLength: number, placeholder: string) => (
    <Field label={label}><StepInput label={label} look="box" value={draft[key]} maxLength={maxLength} placeholder={placeholder} onValue={(value) => paint({ [key]: value })} /></Field>
  );
  return (
    <StepDialog stepKey="event-look" question={`「${card.title}」 화면 꾸미기`} wide form={false} busy={busy || settling} error={error} quit={dirty ? QUIT_EDITING : null} onClose={onClose}
      sub={wheel ? "참가자 휴대폰과 행사장 TV에 함께 쓰입니다." : kind === "quiz" ? "행사장 TV에 쓰입니다. 참가자 휴대폰의 퀴즈도 같은 배경색이 됩니다." : "이 이벤트가 나오는 행사장 TV에 쓰입니다."}
      link={{ label: "처음 모습으로", disabled: sameLook(draft, EMPTY_LOOK), onPress: () => { setCustom(false); setError(""); setDraft(EMPTY_LOOK); } }} secondary={{ label: "취소", onPress: onClose }} primary={{ label: "저장", disabled: !dirty, onPress: () => void save() }}>
      <div className={look.look} data-side={wheel ? "phone" : "tv"}>
        <div className={look.lookFields}>
          <Field label="배경">
            <Swatches label="배경" free items={choices(plainGround, wheel ? WHEEL_GROUNDS : GROUNDS, draft.bgColor)} value={draft.bgImage ? null : draft.bgColor} onPick={(bgColor) => paint({ bgColor: bgColor.toLowerCase(), bgImage: null })} />
            {draft.bgImage ? <p className={look.fileName}>{draft.bgImage.name || "올린 사진"}</p> : null}
            <FilePick name="배경" label={draft.bgImage ? "사진 바꾸기" : "사진 고르기"} disabled={busy} onPick={(file) => void pickPhoto(file)}>
              {draft.bgImage ? <ProductButton type="button" variant="ghost" disabled={busy} onClick={() => paint({ bgImage: null })}>빼기</ProductButton> : null}
            </FilePick>
          </Field>
          {wheel ? (
            <Field label="돌림판">
              <Swatches label="돌림판" items={[{ value: "", name: "원래대로", show: wheelPaint(WHEEL) }, ...WHEELS.map((item) => ({ value: item.colors.join(), name: item.name, show: wheelPaint(item.colors) })), { value: CUSTOM, name: "직접 고르기", show: RAINBOW }]} value={wheelValue} onPick={paintWheel} />
              {custom && draft.wheelColors ? (
                <div className={look.pair}>
                  {draft.wheelColors.slice(0, 2).map((color, index) => (
                    <label key={index}><input type="color" value={color} onChange={(event) => paint({ wheelColors: draft.wheelColors?.map((item, at) => (at === index ? event.target.value.toLowerCase() : item)) ?? null })} />{index === 0 ? "첫 번째 색" : "두 번째 색"}</label>
                  ))}
                </div>
              ) : null}
            </Field>
          ) : null}
          <Field label="글자색"><Swatches label="글자색" items={choices(plainInk, inks, draft.textColor)} value={draft.textColor} onPick={(textColor) => paint({ textColor })} /></Field>
          {wheel ? null : <Field label="강조색"><Swatches label="강조색" items={choices(sceneAccent({ ...tv, accentColor: plain.accentColor }, kind), accents, draft.accentColor)} value={draft.accentColor} onPick={(accentColor) => paint({ accentColor })} /></Field>}
          {wheel || kind === "draw" ? words("title", "제목", 40, wheel ? wheel.name || "룰렛 이벤트" : card.title) : null}
          {words("guide", "안내 글", 80, ["roulette", "survey", "qa"].includes(target.scene.type) ? "비워 두면 원래 안내가 나옵니다" : "제목 아래에 한 줄로 나옵니다")}
          {wheel ? words("button", "돌리는 버튼의 글", 8, "돌리기") : null}
        </div>
        <div className={look.lookPreview} data-two={wheel ? "" : undefined}>
          {wheel ? (
            <DeviceFrame variant="phone" maxDisplayWidth={232} scrollLabel="참가자 휴대폰 미리보기" caption="참가자 휴대폰">
              <div inert>
                <AttendeeSurface className={home.homePage} data-home-view="roulette" style={{ "--attendee-page-min": "700px", ...wheelScreen(phone) } as React.CSSProperties}>
                  <AttendeeTopBar title={phone?.title || wheel.name || "룰렛 이벤트"} backLabel="돌아가기" onBack={() => undefined} />
                  <div className={home.tabPanel} style={{ minHeight: 640 }}>
                    <RouletteCard look={phone} result={null} settlingResult={null} spinning={false} open waiting="" placement="inside" onSpin={() => undefined} onSettled={() => undefined}
                      prizes={wheel.prizes.map((prize, index) => ({ id: prize.id || String(index), tier: index + 1, label: prize.label, ...(prize.noReward ? { noReward: true as const } : {}) }))} />
                  </div>
                </AttendeeSurface>
              </div>
            </DeviceFrame>
          ) : null}
          <LiveStylePreview eventId={eventId} eventName={eventName} eventDate={eventDate} eventSlug={eventSlug} scene={wheel ? { ...target.scene, options: wheel.prizes.map((prize) => prize.label) } : target.scene} stored={now} scope={target.id} draft={draft} old={{ drawStyle: workspace.drawStyle, quizConfig: workspace.quizConfig }} maxDisplayWidth={wheel ? 232 : 360}
            caption={wheel ? "행사장 TV" : ["poll", "vote"].includes(target.scene.type) ? "행사장 TV · 표 수는 보기로 넣은 숫자입니다" : "행사장 TV"} />
        </div>
      </div>
    </StepDialog>
  );
}
