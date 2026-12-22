import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { text } from "../../../../lib/json-guards";
import { PROGRAM_STATE_WORD, publicEventRows } from "../../../../lib/attendee-home-extras";
import ProductLink from "../../../ui/ProductLink";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import AttendeeSurface from "../ui/AttendeeSurface";
import GuideAutoRefresh from "../GuideAutoRefresh";
import EventBanner from "../EventBanner";
import { readAttendeeTheme } from "../event-theme";
import styles from "./program.module.css";

// The attendee 프로그램 screen (2026-12-23, owner): the events this event runs — open ones first, then the waiting and the ended —
// each row to its existing screen. The timetable, time and place are on 행사 안내. Public projection only: the server already
// drops unpublished programs.
export const metadata: Metadata = { robots: { index: false } };

const PUBLIC_FETCH_TIMEOUT_MS = 12000;

type PublicProgramPayload = {
  event?: { name?: unknown; features?: unknown } | null;
  workspace?: Record<string, unknown> | null;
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

export default async function ProgramPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadProgramPage(slug);
  if (!data) notFound();
  const workspace = data.workspace ?? {};
  const eventName = text(data.event?.name);
  const theme = readAttendeeTheme(slug, workspace);
  const events = publicEventRows(slug, data.event?.features, workspace);

  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={theme.accent ?? undefined} className={`${styles.page} public-event-page`}>
      <GuideAutoRefresh slug={slug} renderedAt={Date.now()} />
      <EventBanner theme={theme} title={eventName || "행사"} />
      <div className={styles.body}>
        <header className={styles.head}>
          <ProductLink variant="ghost" className={styles.back} href={`/event/${encodeURIComponent(slug)}/home`} aria-label="참가자 홈으로 돌아가기">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </ProductLink>
          <h1>프로그램</h1>
        </header>

        <section className={styles.card} aria-labelledby="program-events-title">
          <h2 id="program-events-title" className={styles.cardTitle}>라이브 이벤트</h2>
          {events.length ? (
            <AttendeeList className={styles.events}>
              {events.map((event) => <AttendeeListRow key={event.key} icon={event.icon} title={event.title} meta={event.meta} href={event.href} trailing={PROGRAM_STATE_WORD[event.state] || undefined} />)}
            </AttendeeList>
          ) : <p className={styles.empty}>아직 열린 이벤트가 없습니다.</p>}
        </section>

        <footer className={styles.brand}>
          <span className={styles.wordmark}>EVENTOUCH</span>
          <span className={styles.tagline}>All-in-One Event Console</span>
        </footer>
      </div>
    </AttendeeSurface>
  );
}
