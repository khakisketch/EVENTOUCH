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
import GuideAutoRefresh from "./GuideAutoRefresh";
import GuideVenueCard from "./GuideVenueCard";
import AttendeeStateMessage from "./ui/AttendeeStateMessage";
import { readAttendeeTheme } from "./event-theme";
import GuideIcon, { type GuideIconType } from "./GuideIcon";
import PublicProgramSchedule, { type PublicProgramScheduleItem } from "./PublicProgramSchedule";
import AddressCopyButton from "./AddressCopyButton";
import TabTicketChoice from "./TabTicketChoice";
import OpenOnHash from "./OpenOnHash";
import ContactText from "./ui/ContactText";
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

// 서버가 공개한 파일 id와 설명이 모두 있을 때만 그림으로 쓴다.
function publicImage(slug: string, value: unknown, altFrom?: unknown): { alt: string; src: string } | null {
  const image = typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
  const fileId = text(image?.fileId);
  const alt = text(altFrom ?? image?.alt).trim();
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(fileId) || !alt) return null;
  return { alt, src: `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(fileId)}` };
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ preview?: string | string[]; from?: string | string[] }>;
}) {
  const { slug } = await params;
  // The console's phone preview shows a registered attendee: no signup or recovery entry on this page either.
  const query = await searchParams;
  const attendeePreview = query?.preview === "attendee";
  // The home's 행사장 정보 row opens this page with ?from=home: only that visitor is told the place is still being prepared.
  const fromHomeVenue = query?.from === "home";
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
          image: publicImage(slug, session.image),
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
  // Only a published timetable is projected.
  const timetableValue = workspace.timetable && typeof workspace.timetable === "object" ? workspace.timetable as Record<string, unknown> : null;
  const timetable = publicImage(slug, timetableValue?.image, timetableValue?.alt ?? "");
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
  // Event facts remain available below the guide sections.
  const clock = event.start ? `${event.start}${event.end ? `–${event.end}` : ""}` : "";
  const whenText = showSchedule ? date?.shortLabel ?? date?.label ?? event.date : "";
  const dday = !showSchedule ? "" : event.stage.toUpperCase() === "ENDED" ? "종료" : ddayLabel(event.date);
  const whereText = showVenue ? venueName || venueAddress : "";
  const whereSub = showVenue && venueName && venueAddress ? venueAddress : "";
  // The venue opens only from the place row (AD2): guidance with no name or address (a map, directions,
  // a note) still gets that row under the feature's own name, instead of disappearing with the old section.
  const whereLabel = whereText || (showVenue && hasVenue ? "장소 안내" : "");
  const stageLabel = eventStageLabel(event.stage);
  const guideHref = `/event/${encodeURIComponent(slug)}`;


  const recoverable = mayHaveTicket(availability.kind) && !recoveryBlocked;
  const registration = (
    <TabTicketChoice slug={slug} whenPresent={null}>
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
  // 장소 안내 is on but no place is entered yet: the home's 행사장 정보 row (기획안 p107) still opens here and says so.
  const venuePending = showVenue && !hasVenue && fromHomeVenue;
  const facts = whenText || whereLabel || venuePending ? (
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
      {whereLabel ? (
        showVenue && hasVenue ? (
          // Tap the place to open the address, directions and map right here.
          <details id="public-venue" className={styles.venueFold}>
            <summary className={styles.factRow} data-guide-where data-disclosure-indicator="">
              <span className={styles.factIcon} aria-hidden="true"><GuideIcon type="venue" /></span>
              <span className={styles.factText}>
                <span className={styles.factMain}>{whereLabel}</span>
                {whereSub ? <span className={styles.factSub}>{whereSub}</span> : null}
              </span>
            </summary>
            <div className={styles.venueOpen}>
              <OpenOnHash id="public-venue" />
          <GuideVenueCard
            plain
            name={venueName}
            address={venueAddress ? (
              <>
                <div className={styles.addressRow}><AddressCopyButton address={venueAddress} hideText /></div>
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
            </div>
          </details>
        ) : (
          <div className={styles.factRow} data-guide-where>
            <span className={styles.factIcon} aria-hidden="true"><GuideIcon type="venue" /></span>
            <span className={styles.factText}>
              <span className={styles.factMain}>{whereText}</span>
              {whereSub ? <span className={styles.factSub}>{whereSub}</span> : null}
            </span>
          </div>
        )
      ) : venuePending ? (
        <div id="public-venue" className={styles.factRow} data-guide-where data-guide-venue-pending>
          <span className={styles.factIcon} aria-hidden="true"><GuideIcon type="venue" /></span>
          <span className={styles.factText}>
            <span className={styles.factMain}>행사장 정보 준비 중</span>
            <span className={styles.factSub}>운영자가 장소를 등록하면 여기서 오시는 길을 볼 수 있어요.</span>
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
          <ProductLink variant="ghost" className={styles.guideBack} href={`${guideHref}/home${attendeePreview ? "?preview=attendee" : ""}`} aria-label="참가자 홈으로 돌아가기">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </ProductLink>
          <div><p className={styles.eventName}>행사 안내</p><h1>{event.name}</h1></div>
        </header>
        {/* The date, place and the one way in (apply / open my ticket / why it is closed) come first, so the
            primary entry is inside the first phone screen instead of below the whole schedule. */}
        <section className={styles.summary} aria-label="행사 정보">
          {facts}
          {attendeePreview ? null : registration}
          {intro ? <details className={styles.introDetails}><summary data-disclosure-indicator="">행사 소개</summary><p className={styles.summaryIntro}>{intro}</p></details> : null}
        </section>
        <div className={styles.sections}>
          {/* 시간표 (2026-12-23 소유자: 행사 안내에 타임테이블과 시간, 장소): the published sessions with their time and place, then the picture. */}
          {showPrograms ? (
            <GuideSection id="public-program" title="시간표">
              {program.length ? <div className={styles.card}>
                <PublicProgramSchedule program={program} eventDate={showSchedule ? event.date : ""} />
              </div> : null}
              {timetable ? (
                // The picture is the link to the full-size file: a table image is unreadable at phone width.
                <a className={styles.timetableLink} href={timetable.src} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.timetableImage} src={timetable.src} alt={timetable.alt} loading="lazy" decoding="async" />
                  <span className={styles.zoomHint}>타임테이블 크게 보기</span>
                </a>
              ) : null}
              {!program.length && !timetable ? <p className={styles.timetableEmpty}>아직 등록된 시간표가 없습니다.</p> : null}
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

        </div>

        <TabTicketChoice slug={slug} whenPresent={null}>
          {attendeePreview ? null : acceptingSignup && !recoveryBlocked ? (
            <nav className={styles.guideLinks} aria-label="행사 안내와 참여">
              <ProductLink className="button button-secondary" href={`${guideHref}/ticket/recover`}>이미 신청했다면 내 티켓 찾기 <span aria-hidden="true">→</span></ProductLink>
            </nav>
          ) : null}
          {recoveryBlocked && !attendeePreview ? (
            <details className={styles.recoveryDetails}>
              <summary data-disclosure-indicator>이미 신청하셨나요?</summary>
              <p className={styles.recoveryNote} role="note"><ContactText>{noTicketHereNote(recoveryContact)}</ContactText> <ProductLink variant="ghost" href={`${guideHref}/ticket`} prefetch={false}>이 브라우저에서 내 티켓 열기</ProductLink></p>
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
