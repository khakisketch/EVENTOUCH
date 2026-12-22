import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { text } from "../../../../lib/json-guards";
import { featureUnavailableMenus, runningEvents } from "../../../../lib/attendee-home-extras";
import { normalizeHomeMenus, type HomeProgram } from "../../../../lib/attendee-home-menus";
import { sessionDayLabel } from "../../../../lib/attendee-now";
import { timetableDays, timetableTime } from "../../../../lib/program-timetable";
import ProductLink from "../../../ui/ProductLink";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import AttendeeSurface from "../ui/AttendeeSurface";
import GuideAutoRefresh from "../GuideAutoRefresh";
import EventBanner from "../EventBanner";
import { readAttendeeTheme } from "../event-theme";
import styles from "./program.module.css";

// The attendee 프로그램 screen (2026-12-23, owner): 「라이브 이벤트」 — what is open now, each row to its existing screen —
// and 「시간표」 — the timetable picture (tap for full size) and the published programs in time order. Public projection
// only: the server already drops unpublished programs, modules and an unpublished timetable.
export const metadata: Metadata = { robots: { index: false } };

const PUBLIC_FETCH_TIMEOUT_MS = 12000;

type PublicProgramPayload = {
  event?: { name?: unknown; date?: unknown; features?: unknown } | null;
  workspace?: {
    program?: unknown;
    timetable?: unknown;
    modules?: unknown;
    booths?: unknown;
    teams?: unknown;
    voteConfig?: { status?: unknown } | null;
    rouletteView?: { open?: unknown } | null;
    quizLive?: unknown;
    pageExperience?: { published?: { showPrograms?: unknown; homeMenus?: unknown } } | null;
  } | null;
};

function apiBase(): string {
  return process.env.EVENTOUCH_API_URL ?? "http://127.0.0.1:8776";
}

async function loadProgramPage(slug: string): Promise<PublicProgramPayload | null> {
  const res = await fetch(`${apiBase()}/api/public/events/${encodeURIComponent(slug)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(PUBLIC_FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`행사 정보를 불러오지 못했습니다 (${res.status})`);
  const data = (await res.json()) as PublicProgramPayload;
  return data.event ? data : null;
}

// 일정 이미지: 서버가 공개한 파일 id와 설명이 모두 있을 때만 그림으로 쓴다.
function sessionImage(slug: string, value: unknown): { alt: string; src: string } | null {
  const image = typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
  const fileId = text(image?.fileId);
  const alt = text(image?.alt).trim();
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || !alt) return null;
  return { alt, src: `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}` };
}

export default async function ProgramPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string | string[] }> }) {
  const { slug } = await params;
  // The home's 프로그램 칸 opens this page with ?from=home (2026-12-16): its arrow goes back to the home, and the 행사 안내
  // stays one quiet link away. Any other way in (the guide's 「이벤트·시간표 보기」) goes back to the guide as before.
  const fromHome = (await searchParams).from === "home";
  const data = await loadProgramPage(slug);
  if (!data) notFound();
  const workspace = data.workspace ?? {};
  // The page builder's 프로그램 switch is a promise: a hidden section has no page either.
  if (workspace.pageExperience?.published?.showPrograms === false) notFound();
  const eventName = text(data.event?.name);
  const theme = readAttendeeTheme(slug, workspace);
  const programs = Array.isArray(workspace.program)
    ? workspace.program.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const session = item as Record<string, unknown>;
        if (typeof session.title !== "string") return [];
        return [{
          id: text(session.id),
          title: session.title,
          date: text(session.date),
          start: text(session.start),
          end: text(session.end),
          place: text(session.place),
          image: sessionImage(slug, session.image),
        }];
      })
    : [];
  const eventDate = text(data.event?.date);
  const days = timetableDays(programs, eventDate);
  const modules: HomeProgram[] = Array.isArray(workspace.modules) ? workspace.modules.flatMap((value) => {
    const module = typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
    return module && typeof module.id === "string" && typeof module.title === "string"
      ? [{ id: module.id, title: module.title, ...(typeof module.type === "string" ? { type: module.type } : {}), ...(typeof module.status === "string" ? { status: module.status } : {}) }] : [];
  }) : [];
  const events = runningEvents({
    slug,
    homeMenus: normalizeHomeMenus(workspace.pageExperience?.published?.homeMenus),
    unavailable: featureUnavailableMenus(new Set(Array.isArray(data.event?.features) ? data.event.features.filter((value): value is string => typeof value === "string") : [])),
    programs: modules,
    rouletteOpen: workspace.rouletteView?.open === true,
    teamVoteOpen: workspace.voteConfig?.status === "OPEN" && Array.isArray(workspace.teams) && workspace.teams.length > 0,
    liveQuiz: Boolean(workspace.quizLive),
    boothCount: Array.isArray(workspace.booths) ? workspace.booths.length : 0,
  });
  const timetable = (() => {
    const value = typeof workspace.timetable === "object" && workspace.timetable !== null ? workspace.timetable as Record<string, unknown> : null;
    const image = typeof value?.image === "object" && value.image !== null ? value.image as Record<string, unknown> : null;
    const fileId = text(image?.fileId);
    const alt = text(value?.alt).trim();
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || !alt) return null;
    return { alt, src: `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}` };
  })();
  const guideHref = `/event/${encodeURIComponent(slug)}`;
  const backHref = fromHome ? `${guideHref}/home` : guideHref;

  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={theme.accent ?? undefined} className={`${styles.page} public-event-page`}>
      <GuideAutoRefresh slug={slug} renderedAt={Date.now()} />
      <EventBanner theme={theme} title={eventName || "행사"} />
      <div className={styles.body}>
        <header className={styles.head}>
          <ProductLink variant="ghost" className={styles.back} href={backHref} aria-label={fromHome ? "참가자 홈으로 돌아가기" : "행사 안내로 돌아가기"}>
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </ProductLink>
          <h1>프로그램</h1>
        </header>

        <section className={styles.card} aria-labelledby="program-events-title">
          <h2 id="program-events-title" className={styles.cardTitle}>라이브 이벤트</h2>
          {events.length ? (
            <AttendeeList className={styles.events}>
              {events.map((event) => <AttendeeListRow key={event.key} icon={event.icon} title={event.title} meta={event.meta} href={event.href} />)}
            </AttendeeList>
          ) : <p className={styles.empty}>지금 열려 있는 이벤트가 없습니다.</p>}
        </section>

        <section className={styles.card} aria-labelledby="program-timetable-title">
          <h2 id="program-timetable-title" className={styles.cardTitle}>시간표</h2>
          {days.map((day) => (
            <div className={styles.day} key={day.date || "none"}>
              {days.length > 1 || (day.date && day.date !== eventDate) ? <h3 className={styles.dayTitle}>{day.date ? sessionDayLabel(day.date) : "날짜 미정"}</h3> : null}
              <div className={styles.sessionHead} aria-hidden="true"><span>시간</span><span>프로그램</span><span>장소</span></div>
              <ol className={styles.sessions}>
                {day.items.map((item) => (
                  <li key={item.id || `${item.start}${item.title}`} className={styles.session}>
                    <span className={styles.sessionTime}>{timetableTime(item)}</span>
                    <strong className={styles.sessionText}>{item.title}</strong>
                    <span className={styles.sessionPlace}>{item.place.trim() || "-"}</span>
                    {item.image ? (
                      <a className={styles.sessionImageLink} href={item.image.src} target="_blank" rel="noopener noreferrer" aria-label={`${item.title} 이미지 크게 보기 (새 탭)`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img className={styles.sessionImage} src={item.image.src} alt={item.image.alt} loading="lazy" decoding="async" />
                      </a>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {timetable ? (
            // The picture itself is the link to the full-size file: a table image is unreadable at phone width, and
            // the browser's own zoom and download controls come with it.
            <a className={styles.timetableLink} href={timetable.src} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.timetableImage} src={timetable.src} alt={timetable.alt} decoding="async" />
              <span className={styles.zoomHint}>타임테이블 크게 보기</span>
            </a>
          ) : null}
          {!timetable && !days.length ? <p className={styles.empty}>아직 등록된 시간표가 없습니다.</p> : null}
        </section>

        {fromHome ? <p className={styles.guideLink}><ProductLink variant="ghost" href={guideHref}>행사 안내 보기</ProductLink></p> : null}

        <footer className={styles.brand}>
          <span className={styles.wordmark}>EVENTOUCH</span>
          <span className={styles.tagline}>All-in-One Event Console</span>
        </footer>
      </div>
    </AttendeeSurface>
  );
}
