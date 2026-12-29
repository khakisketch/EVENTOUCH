import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { publicEventRows } from "../../../../lib/attendee-home-extras";
import AttendeeListRow, { AttendeeList } from "../ui/AttendeeListRow";
import AttendeeSurface from "../ui/AttendeeSurface";
import AttendeeTopBar from "../ui/AttendeeTopBar";
import GuideAutoRefresh from "../GuideAutoRefresh";
import { readAttendeeTheme } from "../event-theme";
import styles from "./program.module.css";

// The attendee 프로그램 screen (2026-12-23, owner): the events this event runs — open ones first, then the waiting and the ended —
// one to a line with what can be done there now (2026-12-29, owner), each to its existing screen. The timetable, time and place
// are on 행사 안내. Public projection only: the server already drops unpublished programs.
export const metadata: Metadata = { robots: { index: false } };

const PUBLIC_FETCH_TIMEOUT_MS = 12000;

type PublicProgramPayload = {
  event?: { features?: unknown } | null;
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
  const theme = readAttendeeTheme(slug, workspace);
  const events = publicEventRows(slug, data.event?.features, workspace);

  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={theme.accent ?? undefined} className={`${styles.page} public-event-page`}>
      <GuideAutoRefresh slug={slug} renderedAt={Date.now()} />
      <div className={styles.body}>
        <AttendeeTopBar title="프로그램" href={`/event/${encodeURIComponent(slug)}/home`} backLabel="참가자 홈으로 돌아가기" />
        {events.length ? (
          <AttendeeList label="프로그램">
            {events.map((event) => <AttendeeListRow key={event.key} large icon={event.icon} title={event.title} meta={event.meta} href={event.href} active={event.state === "open"} />)}
          </AttendeeList>
        ) : <p className={styles.empty}>아직 열린 이벤트가 없습니다.</p>}

        <footer className={styles.brand}>
          <span className={styles.wordmark}>EVENTOUCH</span>
          <span className={styles.tagline}>All-In-One Event Console</span>
        </footer>
      </div>
    </AttendeeSurface>
  );
}
