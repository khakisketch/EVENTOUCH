"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import RichText from "../../../ui/RichText";
import { richImageIds } from "../../../../lib/rich-text";
import { noticeHex, noticeInk } from "../../../../lib/notice-color";
import S from "./home-stories.module.css";

// 홈의 동그라미 줄(소유자 결정 2026-12-10): 「공지」 하나와 「참여하기」 하나. 「공지」는 공지 전체를
// 한 장씩 넘겨 보는 묶음이고, 새로 올라오거나 수정된 공지가 하나라도 있으면 무지개 테두리가 켜진다
// (공지 id와 올린·수정 시각을 함께 기억한다). 「참여하기」는 열린 프로그램이 있을 때만 나오고, 열린
// 목록이 바뀌면 다시 켜진다. 「봤다」는 이 탭에만 기억한다(계정이 없는 참가자 화면은 기기에 남기지 않는다).

// color / textColor: the notice's own card colors ("#rrggbb", owner 2026-12-14); absent = the event color. A card with a
// picture keeps the picture's shade and ignores them.
export type HomeStory = { id: string; kind: "notice"; title: string; body: string; pinned: boolean; color?: string; textColor?: string; at?: string };
/** The 참여하기 circle: `key` changes whenever the set of open programs does; `note` is the line under it. */
export type HomePlayCircle = { key: string; note: string; onOpen?: () => void };

const SEEN_PREFIX = "eventouch.story-seen.";

function readSeen(slug: string): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(SEEN_PREFIX + slug);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function writeSeen(slug: string, seen: Set<string>) {
  try { window.sessionStorage.setItem(SEEN_PREFIX + slug, JSON.stringify([...seen].slice(-200))); } catch { /* storage blocked: rings simply stay coloured */ }
}

/** What this tab has already looked at (notice ids with their `at`, and `play:<open set>`). */
export function useStorySeen(slug: string) {
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  useEffect(() => { if (slug) setSeen(readSeen(slug)); }, [slug]);
  // Written to the tab at once (not in a state updater): a tile that marks notices read and then
  // switches the screen unmounts before React would run the updater.
  const remember = useCallback((id: string) => {
    if (!slug) return;
    const stored = readSeen(slug);
    if (!stored.has(id)) writeSeen(slug, stored.add(id));
    setSeen((current) => current.has(id) ? current : new Set<string>(current).add(id));
  }, [slug]);
  return { seen, remember };
}

/** Who posts the stories (the event, like an account) and where an uploaded picture is fetched from. */
export type StoryAccount = { name: string; avatar: string | null; imageSrc: (fileId: string) => string };
const NO_ACCOUNT: StoryAccount = { name: "공지", avatar: null, imageSrc: () => "" };

/** The notice viewer, opened at the first unread notice; focus goes back to the opener on close. */
export function useNoticeViewer(stories: HomeStory[], seen: Set<string>, remember: (id: string) => void, account: StoryAccount = NO_ACCOUNT) {
  // The viewer keeps the order it opened with: marking a story seen must not reshuffle what is on screen.
  const [open, setOpen] = useState<{ list: HomeStory[]; index: number } | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const markSeen = useCallback((story: HomeStory) => remember(story.id), [remember]);
  const show = (opener: HTMLButtonElement) => {
    openerRef.current = opener;
    const first = stories.findIndex((story) => !seen.has(story.id));
    setOpen({ list: stories, index: first < 0 ? 0 : first });
  };
  const viewer = open && open.list[open.index] ? (
    <StoryViewer
      stories={open.list}
      account={account}
      index={open.index}
      onIndex={(next) => setOpen({ list: open.list, index: next })}
      onShow={markSeen}
      onClose={() => { setOpen(null); requestAnimationFrame(() => openerRef.current?.focus({ preventScroll: true })); }}
    />
  ) : null;
  return { show, viewer };
}

export default function HomeStories({ slug, stories, play = null, preview = false }: {
  slug: string;
  stories: HomeStory[];
  play?: HomePlayCircle | null;
  preview?: boolean;
}) {
  const { seen, remember } = useStorySeen(slug);
  const { show, viewer } = useNoticeViewer(stories, seen, remember);

  if (!stories.length && !play) return null;

  const fresh = stories.filter((story) => !seen.has(story.id)).length;
  const playKey = play ? `play:${play.key}` : "";
  const playSeen = play ? seen.has(playKey) : true;

  return (
    <>
      <ul className={S.rail} aria-label="새 소식">
        {stories.length ? (
          <li className={S.item}>
            <button
              type="button"
              className={S.story}
              data-seen={fresh === 0 || undefined}
              data-home-story="notice"
              disabled={preview}
              onClick={(event) => show(event.currentTarget)}
              aria-label={`공지 ${stories.length}개${fresh ? `, 새 소식 ${fresh}개` : ""}`}
            >
              <span className={S.ring} aria-hidden="true">
                <span className={S.face} data-kind="notice"><NoticeIcon pinned={false} /></span>
              </span>
              <span className={S.label} aria-hidden="true">공지</span>
              <span className={S.note} aria-hidden="true">{fresh ? `새 소식 ${fresh}` : `${stories.length}개`}</span>
            </button>
          </li>
        ) : null}
        {play ? (
          <li className={S.item}>
            <button
              type="button"
              className={S.story}
              data-seen={playSeen || undefined}
              data-home-story="play"
              disabled={preview || !play.onOpen}
              onClick={() => { remember(playKey); play.onOpen?.(); }}
              aria-label={`참여하기, ${play.note}`}
            >
              <span className={S.ring} aria-hidden="true">
                <span className={S.face} data-kind="play"><PlayIcon /></span>
              </span>
              <span className={S.label} aria-hidden="true">참여하기</span>
              <span className={S.note} aria-hidden="true">{play.note}</span>
            </button>
          </li>
        ) : null}
      </ul>
      {viewer}
    </>
  );
}

function PlayIcon() {
  return <svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /></svg>;
}

// The viewer moves like the stories people know: the strip follows the finger and settles on the
// next card, a pull down shrinks the sheet and lets it go, each card runs its own bar and moves on by
// itself, and a press holds it. Reduced motion keeps every control and drops the movement and the timer.
const DRAG_LOCK = 8;
const SWIPE_DISTANCE = 0.22;
const CLOSE_DISTANCE = 110;
const MOVE_MS = 280;

function storyDuration(story: HomeStory): number {
  const length = [...story.title].length + [...story.body].length;
  return Math.min(12000, 4500 + length * 45);
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

function StoryViewer({ stories, account, index, onIndex, onShow, onClose }: {
  stories: HomeStory[];
  account: StoryAccount;
  index: number;
  onIndex: (index: number) => void;
  onShow: (story: HomeStory) => void;
  onClose: () => void;
}) {
  const story = stories[index];
  const reduced = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const gesture = useRef<{ x: number; y: number; at: number; axis: "x" | "y" | null } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [held, setHeld] = useState(false);
  const [phase, setPhase] = useState<"enter" | "open" | "leave">("enter");

  useEffect(() => { onShow(story); }, [story, onShow]);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => setPhase("open"));
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { cancelAnimationFrame(frame); document.body.style.overflow = previous; };
  }, []);

  const leave = useCallback(() => {
    if (reduced) { onClose(); return; }
    setPhase("leave");
    window.setTimeout(onClose, 220);
  }, [onClose, reduced]);

  const go = useCallback((next: number) => {
    if (next < 0) { setDrag({ x: 0, y: 0 }); return; }
    if (next >= stories.length) { leave(); return; }
    setDrag({ x: 0, y: 0 });
    onIndex(next);
  }, [leave, onIndex, stories.length]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); leave(); }
    else if (event.key === "ArrowRight") { event.preventDefault(); go(index + 1); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); go(index - 1); }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    gesture.current = { x: event.clientX, y: event.clientY, at: performance.now(), axis: null };
    event.currentTarget.setPointerCapture(event.pointerId);
    setHeld(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.axis) {
      if (Math.abs(dx) < DRAG_LOCK && Math.abs(dy) < DRAG_LOCK) return;
      start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      setDragging(true);
    }
    if (start.axis === "x") {
      // Past either end the strip gives a little and resists.
      const edge = (dx > 0 && index === 0) || (dx < 0 && index === stories.length - 1);
      setDrag({ x: edge ? dx / 3 : dx, y: 0 });
    } else setDrag({ x: 0, y: Math.max(0, dy) });
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    gesture.current = null;
    setHeld(false);
    if (!start) return;
    const dx = event.clientX - start.x;
    const width = stageRef.current?.clientWidth || window.innerWidth;
    setDragging(false);
    if (!start.axis) {
      // A short tap moves on (the left third goes back); a long press only paused.
      if (performance.now() - start.at < 350) {
        const rect = event.currentTarget.getBoundingClientRect();
        go(event.clientX - rect.left < rect.width / 3 ? index - 1 : index + 1);
      }
      return;
    }
    if (start.axis === "y") {
      if (event.clientY - start.y > CLOSE_DISTANCE) leave();
      else setDrag({ x: 0, y: 0 });
      return;
    }
    if (dx < -width * SWIPE_DISTANCE) go(index + 1);
    else if (dx > width * SWIPE_DISTANCE && index > 0) go(index - 1);
    else setDrag({ x: 0, y: 0 });
  };
  const onPointerCancel = () => { gesture.current = null; setHeld(false); setDragging(false); setDrag({ x: 0, y: 0 }); };

  const pull = Math.min(1, drag.y / 400);
  const sheetStyle = {
    transform: phase === "enter" ? "translateY(6%) scale(.92)" : phase === "leave" ? "translateY(18%) scale(.9)" : drag.y ? `translateY(${drag.y}px) scale(${1 - pull * 0.12})` : undefined,
    opacity: phase === "open" ? undefined : 0,
    borderRadius: drag.y || phase !== "open" ? "var(--r-card)" : undefined,
    transition: dragging || reduced ? "none" : undefined,
  } as CSSProperties;
  const trackStyle = {
    transform: `translateX(calc(${-index * 100}% + ${drag.x}px))`,
    transition: dragging || reduced ? "none" : `transform ${MOVE_MS}ms cubic-bezier(.2,.8,.2,1)`,
  } as CSSProperties;
  const running = !held && !dragging && phase === "open" && !reduced;

  return (
    <div className={S.backdrop} style={{ opacity: phase === "open" ? 1 - pull * 0.8 : 0 }} data-story-viewer="">
      <div
        className={S.viewer}
        style={sheetStyle}
        role="dialog"
        aria-modal="true"
        aria-label={`공지 ${index + 1} / ${stories.length}`}
        onKeyDown={onKeyDown}
      >
        <div className={S.bars} aria-hidden="true">
          {stories.map((item, at) => (
            <i key={item.id} data-state={at < index ? "done" : undefined}>
              {at === index ? (
                <b
                  key={`${item.id}-${index}`}
                  className={S.fill}
                  style={{ animationDuration: `${storyDuration(item)}ms`, animationPlayState: running ? "running" : "paused", ...(reduced ? { animation: "none", width: "100%" } : {}) }}
                  onAnimationEnd={() => go(index + 1)}
                />
              ) : null}
            </i>
          ))}
        </div>
        {/* Like a story: the event as the account, when it was posted, then the close button. */}
        <div className={S.top}>
          <span className={S.avatar} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {account.avatar ? <img src={account.avatar} alt="" decoding="async" /> : <NoticeIcon pinned={false} />}
          </span>
          <span className={S.kind}>
            <b>{account.name}</b>
            {storyTime(story.at) ? <time dateTime={story.at}>{storyTime(story.at)}</time> : null}
          </span>
          {story.pinned ? <span className={S.pin}>고정</span> : null}
          <button ref={closeRef} type="button" className={S.close} onClick={leave} aria-label="닫기">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div
          ref={stageRef}
          className={S.stage}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        >
          <div className={S.track} style={trackStyle}>
            {stories.map((item, at) => (
              <div key={item.id} className={S.slide} aria-hidden={at !== index || undefined} data-active={at === index || undefined}>
                {Math.abs(at - index) > 1 ? null : (
                  <StorySlide story={item} imageSrc={account.imageSrc} />
                )}
              </div>
            ))}
          </div>
          <p className={S.live} aria-live="polite">{story.title}</p>
        </div>
        {/* No visible buttons: tap the sides, swipe, or wait. These stay for keyboards and screen readers. */}
        <div className={S.live}>
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 소식">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
          <button type="button" onClick={() => go(index + 1)} aria-label={index + 1 < stories.length ? "다음 소식" : "닫기"}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/** The story viewer as a still picture, for the console phone preview: the same bars, account line and card the
 * attendee gets on opening 공지사항, showing `index`, drawn in place (no backdrop, timer or gestures). */
export function StoryStill({ stories, index, account, height, footer }: {
  stories: HomeStory[];
  index: number;
  account: StoryAccount;
  height: number;
  footer?: ReactNode;
}) {
  const at = Math.min(Math.max(index, 0), stories.length - 1);
  const story = stories[at];
  if (!story) return null;
  return (
    <div className={S.viewer} style={{ width: "100%", height }} data-story-still="">
      <div className={S.bars} aria-hidden="true">
        {stories.map((item, i) => <i key={item.id} data-state={i <= at ? "done" : undefined} />)}
      </div>
      <div className={S.top}>
        <span className={S.avatar} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {account.avatar ? <img src={account.avatar} alt="" decoding="async" /> : <NoticeIcon pinned={false} />}
        </span>
        <span className={S.kind}><b>{account.name}</b>{storyTime(story.at) ? <time dateTime={story.at}>{storyTime(story.at)}</time> : null}</span>
        {story.pinned ? <span className={S.pin}>고정</span> : null}
      </div>
      <div className={S.stage} style={{ cursor: "default" }}>
        <div className={S.slide} data-active="">
          <StorySlide story={story} imageSrc={account.imageSrc} />
        </div>
        {footer}
      </div>
    </div>
  );
}

const IMAGE = /!\[[^\]]*\]\(file:[^)\s]+\)/g;

// The notice's own colors on its card. A text color alone is used only where it reads on the event color; the card
// asks for the ink the shared rule picks otherwise, so no notice is ever drawn unreadable.
function noticeCardStyle(story: HomeStory): CSSProperties | undefined {
  const color = noticeHex(story.color);
  const textColor = noticeHex(story.textColor);
  if (!color && !textColor) return undefined;
  const ink = noticeInk(color, textColor);
  return { ...(color ? { background: color } : {}), ...(ink ? { color: ink } : {}) };
}

// One notice as a story card: its first picture fills the card with the words over a shade at the
// bottom; without a picture the words sit on the event color. The caption keeps its bold and links.
function StorySlide({ story, imageSrc }: { story: HomeStory; imageSrc: (fileId: string) => string }) {
  const image = richImageIds(story.body)[0];
  const caption = story.body.replace(IMAGE, "").trim();
  return (
    <article className={S.notice} data-pinned={story.pinned || undefined} data-photo={image ? "" : undefined} style={image ? undefined : noticeCardStyle(story)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image ? <img className={S.photo} src={imageSrc(image)} alt="" decoding="async" draggable={false} /> : null}
      <div className={S.words}>
        <h2>{story.title}</h2>
        {caption ? <RichText className={S.caption} source={caption} imageSrc={imageSrc} /> : null}
      </div>
    </article>
  );
}

// 「방금 · 12분 전 · 3시간 전 · 어제 · 12월 9일」, the way stories say when.
function storyTime(value?: string): string {
  const time = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) return "";
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  if (minutes < 48 * 60) return "어제";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: "Asia/Seoul" }).format(new Date(time));
}

function NoticeIcon({ pinned }: { pinned: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {pinned
        ? <path d="M9 4h6l-1 6 4 3v2h-5v5l-1 1-1-1v-5H6v-2l4-3z" />
        : <path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />}
    </svg>
  );
}
