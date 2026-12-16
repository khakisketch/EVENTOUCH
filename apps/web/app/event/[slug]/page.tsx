import Link from "next/link";
import { notFound } from "next/navigation";
import { eventStageLabel } from "../../event-stage";
import { text } from "../../../lib/json-guards";
import { publicEventDate } from "../../../lib/public-event-date";
import { loadVerificationMode } from "../../../lib/verification-mode";
import { publicRecoveryContact } from "../../../lib/public-recovery-contact";
import ProductLink from "../../ui/ProductLink";
import AttendeeSurface from "./ui/AttendeeSurface";
import GuideSection from "./GuideSection";
import GuideNoticeList from "./GuideNoticeList";
import GuideAutoRefresh from "./GuideAutoRefresh";
import GuideVenueCard from "./GuideVenueCard";
import AttendeeStateMessage from "./ui/AttendeeStateMessage";
import { readAttendeeTheme } from "./event-theme";
import GuideIcon, { type GuideIconType } from "./GuideIcon";
import PublicProgramSchedule, { type PublicProgramScheduleItem } from "./PublicProgramSchedule";
import AddressCopyButton from "./AddressCopyButton";
import TabTicketChoice from "./TabTicketChoice";
import { noTicketHereNote } from "./attendee-guidance";
import { mayHaveTicket, signupAvailability } from "./signup-availability";
import styles from "./public-event.module.css";

type PublicEvent = {
  id: string;
  slug: string;
  name: string;
  date: string;
  start: string;
  end: string;
  capacity: number;
  stage: string;
  features: string[];
};

type Notice = { id: string; title: string; body: string; pinned?: boolean };
type PublicWorkspace = {
  notices?: unknown;
  program?: unknown;
  timetable?: unknown;
  venue?: { name?: unknown; address?: unknown; directions?: unknown; contact?: unknown; description?: unknown; map?: unknown } | null;
  registrationOpen?: unknown;
  approvalRequired?: unknown;
  // Capacity reached, computed by the server with the signup writer's own rule.
  full?: unknown;
  // The look (banner, ground, accent) is read by readAttendeeTheme; only the page's own switches stay here.
  pageExperience?: { published?: {
    intro?: unknown;
    showAnnouncements?: unknown;
    showSchedule?: unknown;
    showVenue?: unknown;
    showPrograms?: unknown;
  } } | null;
  photos?: unknown;
  boothMap?: { published?: unknown } | null;
  booths?: unknown;
};

const PUBLIC_FETCH_TIMEOUT_MS = 12000;

function apiBase(): string {
  return process.env.EVENTOUCH_API_URL ?? "http://127.0.0.1:8776";
}

async function loadEvent(slug: string): Promise<{
  event: PublicEvent;
  workspace: PublicWorkspace;
} | null> {
  const res = await fetch(
    `${apiBase()}/api/public/events/${encodeURIComponent(slug)}`,
    { cache: "no-store", signal: AbortSignal.timeout(PUBLIC_FETCH_TIMEOUT_MS) }
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`행사 정보를 불러오지 못했습니다 (${res.status})`);
  const data = (await res.json()) as {
    event?: PublicEvent | null;
    workspace?: PublicWorkspace | null;
  };
  if (!data.event) return null;
  return { event: data.event, workspace: data.workspace ?? {} };
}

// "D-58" / "오늘" for an upcoming event day, in Korea Standard Time. Past events
// say nothing: their stage chip already does.
function ddayLabel(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (!Number.isFinite(days)) return "";
  return days === 0 ? "오늘" : days > 0 ? `D-${days}` : "";
}

export default async function EventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [loaded, verificationMode] = await Promise.all([
    loadEvent(slug),
    loadVerificationMode(),
  ]);
  if (!loaded) notFound();
  const { event, workspace } = loaded;
  // The recover screen itself refuses mock/none transports, so this page
  // must not advertise a recovery that ends there: device + operator
  // guidance replaces the link instead.
  const recoveryBlocked = verificationMode === "mock" || verificationMode === "none";

  const published = workspace.pageExperience?.published ?? {};
  const intro =
    text(published.intro);
  // The page builder's visibility toggles are a promise to attendees: a
  // hidden section never renders here, it only stays editable in console.
  const showAnnouncements = published.showAnnouncements !== false;
  const showSchedule = published.showSchedule !== false;
  const showVenue = published.showVenue !== false && Array.isArray(event.features) && event.features.includes("venue");
  const showPrograms = published.showPrograms !== false;
  const { accent = null } = readAttendeeTheme(slug, workspace);
  const registrationOpen = workspace.registrationOpen === true;
  // The public signup writer only runs on READY/LIVE (participants writer
  // rule publicSignupEvent): an ENDED event with the intake flag still on
  // must not offer a form that can only fail. Each way of being closed (not
  // open, closed, full, ended) gets its own line and next step; a full event
  // that takes approvals still queues a waiting list, so it stays open.
  const availability = signupAvailability({
    stage: event.stage,
    registrationOpen,
    full: workspace.full === true,
    approvalRequired: workspace.approvalRequired === true,
  });
  const acceptingSignup = availability.kind === "open";
  const notices: Notice[] = Array.isArray(workspace.notices)
    ? workspace.notices.flatMap((item) => {
        if (typeof item !== "object" || item === null) return [];
        const notice = item as Record<string, unknown>;
        if (typeof notice.title !== "string") return [];
        return [{
          id: text(notice.id),
          title: notice.title,
          body: text(notice.body),
          pinned: notice.pinned === true,
        }];
      })
    : [];
  const program: PublicProgramScheduleItem[] = Array.isArray(workspace.program)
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
          speaker: text(session.speaker),
          speakers: Array.isArray(session.speakers)
            ? session.speakers.filter((name): name is string => typeof name === "string")
            : [],
          description: text(session.description),
        }];
      })
    : [];
  const venue = workspace.venue ?? {};
  const venueName = text(venue.name);
  const venueAddress = text(venue.address);
  const venueDirections = text(venue.directions);
  const venueContact = text(venue.contact);
  const recoveryContact = publicRecoveryContact(workspace, event.features);
  const venueDescription = text(venue.description);
  const venueMap = (() => {
    const map = venue.map && typeof venue.map === "object" ? venue.map as Record<string, unknown> : null;
    const image = map?.image && typeof map.image === "object" ? map.image as Record<string, unknown> : null;
    const fileId = text(image?.fileId);
    const alt = text(map?.alt).trim();
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || !alt) return null;
    return { alt, src: `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}` };
  })();
  // Only a published timetable is projected; its page is one tap from the schedule.
  const hasTimetable = (() => {
    const value = workspace.timetable && typeof workspace.timetable === "object" ? workspace.timetable as Record<string, unknown> : null;
    const image = value?.image && typeof value.image === "object" ? value.image as Record<string, unknown> : null;
    return /^[A-Za-z0-9_-]{1,160}$/.test(text(image?.fileId)) && Boolean(text(value?.alt).trim());
  })();
  const hasProgramSection = showPrograms && (program.length > 0 || hasTimetable);
  const hasVenue = Boolean(venueName || venueAddress || venueDirections || venueContact || venueDescription || venueMap);
  const date = publicEventDate(event.date);
  // Published booth map only: draft placements never surface here.
  const boothMap = (() => {
    const source = workspace.boothMap as { published?: unknown } | undefined;
    const published = source && typeof source === "object" ? source.published : null;
    if (!published || typeof published !== "object") return null;
    const map = published as Record<string, unknown>;
    const image = map.image && typeof map.image === "object" ? (map.image as Record<string, unknown>) : null;
    if (!image || typeof image.fileId !== "string") return null;
    const width = Number(image.width);
    const height = Number(image.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
    const points = Array.isArray(map.points)
      ? map.points.flatMap((item) => {
          if (typeof item !== "object" || item === null) return [];
          const point = item as Record<string, unknown>;
          const x = Number(point.x);
          const y = Number(point.y);
          if (typeof point.boothId !== "string" || !Number.isFinite(x) || !Number.isFinite(y)) return [];
          return [{ boothId: point.boothId, x, y }];
        })
      : [];
    const booths = Array.isArray(workspace.booths)
      ? workspace.booths.flatMap((item) => {
          if (typeof item !== "object" || item === null) return [];
          const booth = item as Record<string, unknown>;
          if (typeof booth.id !== "string") return [];
          return [{ id: booth.id, name: text(booth.name) }];
        })
      : [];
    return { fileId: image.fileId, points, booths };
  })();
  const publicSections = [
    showAnnouncements && notices.length ? { id: "public-notices", label: "공지", icon: "notice" as GuideIconType } : null,
    hasProgramSection ? { id: "public-program", label: "일정", icon: "program" as GuideIconType } : null,
    boothMap ? { id: "public-booth-map", label: "부스 지도", icon: "map" as GuideIconType } : null,
    showVenue && hasVenue ? { id: "public-venue", label: "장소", icon: "venue" as GuideIconType } : null,
  ].filter((section): section is { id: string; label: string; icon: GuideIconType } => Boolean(section));
  // Event facts remain available below the guide sections.
  const clock = event.start ? `${event.start}${event.end ? `–${event.end}` : ""}` : "";
  const whenText = showSchedule ? date?.shortLabel ?? date?.label ?? event.date : "";
  const dday = showSchedule ? ddayLabel(event.date) : "";
  const whereText = showVenue ? venueName || venueAddress : "";
  const whereSub = showVenue && venueName && venueAddress ? venueAddress : "";
  const stageLabel = eventStageLabel(event.stage);
  const guideHref = `/event/${encodeURIComponent(slug)}`;


  const recoverable = mayHaveTicket(availability.kind) && !recoveryBlocked;
  const registration = (
    <TabTicketChoice slug={slug} whenPresent={
      <GuideCard
        href={`${guideHref}/ticket`}
        prefetch={false}
        label="내 티켓 열기"
        sub={acceptingSignup ? stageLabel : availability.title}
      />
    }>
      {acceptingSignup ? (
        <GuideCard
          href={`${guideHref}/register`}
          label={availability.waitlist ? "대기 신청하기" : "참가 신청하기"}
          sub={availability.waitlist ? "정원이 마감되어 대기 신청으로 받고 있습니다" : `${stageLabel} · 접수 중`}
        />
      ) : (
        <div className={styles.closedStack}>
          <AttendeeStateMessage kind="info" title={availability.title} className={styles.closedCard}>{availability.next}</AttendeeStateMessage>
          {recoverable ? (
            <GuideCard href={`${guideHref}/ticket/recover`} label="이미 신청했다면 내 티켓 찾기" sub="신청한 연락처로 다시 열 수 있습니다" />
          ) : null}
        </div>
      )}
    </TabTicketChoice>
  );
  const facts = whenText || whereText ? (
    <div className={styles.factRows}>
      {whenText ? (
        <div className={styles.factRow} data-guide-when>
          <span className={styles.factIcon} aria-hidden="true"><GuideIcon type="calendar" /></span>
          <span className={styles.factText}>
            <span className={styles.factMain}>{date ? <time dateTime={date.dateTime}>{whenText}</time> : whenText}</span>
            <span className={styles.factSub}>{clock || "시간 미정"}</span>
          </span>
          {dday ? <span className={styles.dday}>{dday}</span> : null}
        </div>
      ) : null}
      {whereText ? (
        <div className={styles.factRow} data-guide-where>
          <span className={styles.factIcon} aria-hidden="true"><GuideIcon type="venue" /></span>
          <span className={styles.factText}>
            <span className={styles.factMain}>{whereText}</span>
            {whereSub ? <span className={styles.factSub}>{whereSub}</span> : null}
          </span>
        </div>
      ) : null}
    </div>
  ) : null;

  const photoUrl = (fileId: string) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}`;

  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={accent ?? undefined} className={`${styles.guidePage} public-event-page`}>
      <GuideAutoRefresh slug={slug} renderedAt={Date.now()} />
      <div className={styles.guideBody}>
        <header className={styles.guideHeader}>
          {/* The same quiet back arrow as every attendee detail screen; the ticket entry lives in the summary card only. */}
          <ProductLink variant="ghost" className={styles.guideBack} href={`${guideHref}/home`} aria-label="참가자 홈으로 돌아가기">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </ProductLink>
          <div><p className={styles.eventName}>행사 안내</p><h1>{event.name}</h1></div>
        </header>
        {/* The date, place and the one way in (apply / open my ticket / why it is closed) come first, so the
            primary entry is inside the first phone screen instead of below the whole schedule. */}
        <section className={styles.summary} aria-label="행사 정보">
          {facts}
          {registration}
          {intro ? <details className={styles.introDetails}><summary data-disclosure-indicator="">행사 소개</summary><p className={styles.summaryIntro}>{intro}</p></details> : null}
        </section>
        {publicSections.length ? <nav className={styles.guideNav} aria-label="행사 안내 바로가기">
          {publicSections.map(section => <a key={section.id} href={`#${section.id}`}><GuideIcon type={section.icon} />{section.label}</a>)}
        </nav> : null}
        <div className={styles.sections}>
          {showAnnouncements && notices.length ? (
            <GuideSection id="public-notices" title="공지">
              <GuideNoticeList notices={notices} imageSrc={photoUrl} />
            </GuideSection>
          ) : null}

          {hasProgramSection ? (
            <GuideSection id="public-program" title="일정">
              {program.length ? <div className={styles.card}>
                <PublicProgramSchedule program={program} eventDate={showSchedule ? event.date : ""} />
              </div> : null}
              <ProductLink variant="ghost" className={styles.programLink} href={`${guideHref}/program`}>
                {hasTimetable ? "타임테이블·전체 프로그램 보기" : "장소별 프로그램 보기"} <span aria-hidden="true">→</span>
              </ProductLink>
            </GuideSection>
          ) : null}

          {boothMap ? (
            <GuideSection id="public-booth-map" title="부스 지도">
              <div className={styles.card}>
                <div className={styles.mapWrap}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.mapImage} src={photoUrl(boothMap.fileId)} alt="행사장 부스 배치도" loading="lazy" decoding="async" />
                  {boothMap.points.map((point) => {
                    const booth = boothMap.booths.find((item) => item.id === point.boothId);
                    if (!booth) return null;
                    return (
                      <span key={point.boothId} className={styles.mapPoint} style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}>
                        {booth.name}
                      </span>
                    );
                  })}
                </div>
              </div>
            </GuideSection>
          ) : null}

          {showVenue && hasVenue ? (
            <GuideSection id="public-venue" title="장소">
              <GuideVenueCard
                name={venueName}
                address={venueAddress ? (
                  <>
                    <div className={styles.addressRow}><AddressCopyButton address={venueAddress} /></div>
                    <a className={styles.mapLink} href={`https://map.naver.com/p/search/${encodeURIComponent(venueAddress)}`} target="_blank" rel="noopener noreferrer">
                      지도에서 보기 <span aria-hidden="true">↗</span><span className="sr-only"> (새 탭)</span>
                    </a>
                  </>
                ) : null}
                directions={venueDirections}
                description={venueDescription}
                contact={venueContact}
                // A normal image/link preserves zoom and the browser's download controls.
                map={venueMap ? { ...venueMap, caption: <a className="button button-secondary" href={venueMap.src} target="_blank" rel="noopener noreferrer">안내도 크게 보기 (새 탭)</a> } : null}
              />
            </GuideSection>
          ) : null}
        </div>

        <TabTicketChoice slug={slug} whenPresent={
          // No empty landmark: with intake closed and recovery withheld there is nothing to link here.
          acceptingSignup || !recoveryBlocked ? <nav className={styles.guideLinks} aria-label="행사 안내와 참여">
            {acceptingSignup ? (
              <a className="button button-secondary" href={`${guideHref}/register`} target="_blank" rel="noopener noreferrer">
                다른 참가자 신청 (새 탭) <span aria-hidden="true">→</span>
              </a>
            ) : null}
            {/* A tab may hold someone else's ticket: recovery stays reachable here, as it was before. */}
            {!recoveryBlocked ? (
              <ProductLink className="button button-secondary" href={`${guideHref}/ticket/recover`}>이미 신청했다면 내 티켓 찾기 <span aria-hidden="true">→</span></ProductLink>
            ) : null}
          </nav> : null
        }>
          {acceptingSignup && !recoveryBlocked ? (
            <nav className={styles.guideLinks} aria-label="행사 안내와 참여">
              <ProductLink className="button button-secondary" href={`${guideHref}/ticket/recover`}>이미 신청했다면 내 티켓 찾기 <span aria-hidden="true">→</span></ProductLink>
            </nav>
          ) : null}
          {recoveryBlocked ? (
            <details className={styles.recoveryDetails}>
              <summary data-disclosure-indicator>이미 신청하셨나요?</summary>
              <p className={styles.recoveryNote} role="note">{noTicketHereNote(recoveryContact)} <ProductLink variant="ghost" href={`${guideHref}/ticket`} prefetch={false}>이 브라우저에서 내 티켓 열기</ProductLink></p>
            </details>
          ) : null}
        </TabTicketChoice>
      </div>
    </AttendeeSurface>
  );
}

function GuideCard({ href, prefetch, label, sub }: { href: string; prefetch?: boolean; label: string; sub: string }) {
  return <div className={styles.primaryBlock}>
    <Link className={`button button-primary ${styles.primaryAction}`} href={href} prefetch={prefetch}>{label}</Link>
    <p className={styles.primarySub}>{sub}</p>
  </div>;
}
