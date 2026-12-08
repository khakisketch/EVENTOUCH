import ProductLink from "../../../ui/ProductLink";
import TicketView from "./TicketView";
import styles from "./ticket.module.css";
import { attendeeGroundStyle, loadAttendeeEntry } from "../event-theme";
import AttendeeSurface from "../ui/AttendeeSurface";
import { attendeeLook } from "../../../../lib/attendee-look";

// Slice 3 of the frontend migration: the issued ticket. The bearer arrives
// in the address once (from registration) and the client component consumes
// it immediately, keeps it in memory, and cleans the address. Ticket state
// always comes from the server; this page never trusts the link alone.
// The pass sits on the event's own published ground and banner.
export default async function TicketPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { theme, signup } = await loadAttendeeEntry(slug);
  const look = attendeeLook(theme.homeStyle, theme.accent);
  return (
      <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={look.color} mode={look.mode} ground={look.ground} className={`site-page ticket-page ${styles.ticketPage}`} style={attendeeGroundStyle(theme)}>
        <header className={styles.pageHeader}>
          {/* The same quiet back arrow as every attendee detail screen; the title is the pass's own heading below. */}
          <ProductLink variant="ghost" href={`/event/${encodeURIComponent(slug)}/home`} className={styles.returnLink} aria-label="참가자 홈으로 돌아가기">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M19 12H5m7 7-7-7 7-7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </ProductLink>
        </header>
        <TicketView key={slug} slug={slug} theme={theme} signup={signup} />
      </AttendeeSurface>
  );
}
