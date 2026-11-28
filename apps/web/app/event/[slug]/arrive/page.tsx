import type { Metadata } from "next";
import ArriveView from "./ArriveView";
import styles from "./arrive.module.css";
import { attendeeGroundStyle, loadAttendeeTheme } from "../event-theme";
import AttendeeSurface from "../ui/AttendeeSurface";
import ProductLink from "../../../ui/ProductLink";
import { attendeeLook } from "../../../../lib/attendee-look";

// The page a desk poster's QR opens (owner decision 2026-11-25): one button for the browser
// that signed up, name and phone otherwise, or on to the application. Everything about the
// person comes from the server; this page never decides who has arrived.
export const metadata: Metadata = { robots: { index: false } };

export default async function ArrivePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ desk?: string | string[] }>;
}) {
  const { slug } = await params;
  const desk = (await searchParams).desk;
  const deskId = typeof desk === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(desk) ? desk : "";
  // A missing or malformed desk id means the poster's QR was damaged or copied wrong; say so
  // instead of opening a form that can only fail.
  const deskInvalid = !deskId;
  const theme = await loadAttendeeTheme(slug);
  const look = attendeeLook(theme.homeStyle, theme.accent);
  return (
    <AttendeeSurface as="main" id="main-content" tabIndex={-1} color={look.color} mode={look.mode} ground={look.ground} className={`site-page ${styles.page}`} style={attendeeGroundStyle(theme)}>
      <header className="public-page-header">
        <span className="compact-wordmark">EVENTOUCH</span>
        <p className={styles.pageContext}>입장 접수</p>
      </header>
      {deskInvalid ? (
        <section className={styles.sheet}>
          <h1 className={styles.title}>안내판 QR을 다시 찍어 주세요</h1>
          <p role="alert">이 주소에는 데스크 정보가 없거나 올바르지 않습니다. 현장 안내판의 QR을 다시 찍거나 데스크 담당자에게 말씀해 주세요.</p>
          <ProductLink className={styles.quiet} href={`/event/${encodeURIComponent(slug)}`}>행사 안내로</ProductLink>
        </section>
      ) : (
        <ArriveView key={`${slug}:${deskId}`} slug={slug} deskId={deskId} />
      )}
    </AttendeeSurface>
  );
}
