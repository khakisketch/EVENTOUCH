import RecoverForm from "./RecoverForm";
import VerificationUnavailable from "../../VerificationUnavailable";
import AttendeeIcon from "../../AttendeeIcons";
import { attendeeGroundStyle, loadAttendeeTheme } from "../../event-theme";
import { loadVerificationMode } from "../../../../../lib/verification-mode";
import { loadPublicRecoveryContact } from "../../../../../lib/public-recovery-contact";
import AttendeeSurface from "../../ui/AttendeeSurface";
import AttendeeTopBar from "../../ui/AttendeeTopBar";
import { attendeeLook } from "../../../../../lib/attendee-look";
import styles from "../ticket.module.css";

// Verified recovery entry: a code sent to the registered number reconnects
// this browser to the participant's ticket. No account, no password; the
// session the server sets authorizes reads only.
export default async function TicketRecoverPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const [{ slug }, verificationMode] = await Promise.all([params, loadVerificationMode()]);
  // The contact is needed in every mode: a code that never arrives ends at the organizer too.
  const [theme, contact] = await Promise.all([loadAttendeeTheme(slug), loadPublicRecoveryContact(slug)]);
  const look = attendeeLook(theme.homeStyle, theme.accent);
  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={look.color} mode={look.mode} ground={look.ground} className={`site-page registration-page ${styles.ticketPage}`} style={attendeeGroundStyle(theme)}>
      <AttendeeTopBar title="내 티켓 찾기" href={`/event/${encodeURIComponent(slug)}/home`} backLabel="참가자 홈으로 돌아가기" />
      <section className={styles.sheet}>
        <span className={styles.messageIcon} data-tone="info"><AttendeeIcon name="ticket" size={26} /></span>
        <h2 className="registration-title">참가 정보 다시 연결</h2>
        <p className={styles.sheetLead}>{verificationMode === "mock" || verificationMode === "none"
          ? "지금은 휴대폰 번호로 다시 연결할 수 없어, 다른 방법을 안내합니다."
          : "신청할 때 입력한 연락처를 확인하면 티켓을 다시 연결할 수 있습니다."}</p>
        {verificationMode === "mock" || verificationMode === "none" ? (
          <VerificationUnavailable slug={slug} mode={verificationMode} contact={contact} purpose="recover" />
        ) : (
          <RecoverForm slug={slug} contact={contact} />
        )}
      </section>
    </AttendeeSurface>
  );
}
