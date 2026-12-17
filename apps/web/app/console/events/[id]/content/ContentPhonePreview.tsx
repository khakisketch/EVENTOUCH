"use client";

// Always-on attendee phone for the 공지·안내 workspace. The 홈 screen is the
// real AttendeeHomeLanding rendered with the published page design, so the
// background, banner and menu order follow 참가자 페이지 with no copy of
// their rules. 공지·일정·장소 are the event guide's own sections (GuideSection,
// GuideNoticeList, GuideVenueCard) inside the same AttendeeSurface and look
// (a1 white / a2 event ground) an attendee gets, so the phone shows what they see.
// The phone shows what attendees see (published items) plus the one item
// being edited, drawn from the live draft and outlined. The phone is the shared
// DeviceFrame simulator (real 390px layout, scaled to its host); a real phone
// shows the bare screen edge to edge instead.

import type { HomeRowState } from "../../../../../lib/attendee-home-extras";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import AttendeeHomeLanding from "../../../../event/[slug]/home/AttendeeHomeLanding";
import { StoryStill } from "../../../../event/[slug]/home/HomeStories";
import attendeeHomeStyles from "../../../../event/[slug]/home/home.module.css";
import publicStyles from "../../../../event/[slug]/public-event.module.css";
import GuideSection from "../../../../event/[slug]/GuideSection";
import GuideNoticeList from "../../../../event/[slug]/GuideNoticeList";
import GuideVenueCard from "../../../../event/[slug]/GuideVenueCard";
import PublicProgramSchedule, { type PublicProgramScheduleItem } from "../../../../event/[slug]/PublicProgramSchedule";
import AttendeeSurface from "../../../../event/[slug]/ui/AttendeeSurface";
import AttendeeStateMessage from "../../../../event/[slug]/ui/AttendeeStateMessage";
import { type HomeStyle } from "../../../../../lib/attendee-home";
import type { ConfigurableHomeMenu, HomeMenus, HomeProgram } from "../../../../../lib/attendee-home-menus";
import { homeSurfaceStyle } from "../../../../../lib/home-surface";
import DeviceFrame, { deviceSize } from "../../../console-ui/DeviceFrame";
import PreviewHead, { type PreviewAudience, type PreviewSource } from "../../../console-ui/PreviewHead";
import ProductLink from "../../../../ui/ProductLink";
import ProductButton from "../../../../ui/ProductButton";
import styles from "./content-preview.module.css";

export type PreviewScreen = "home" | "notice" | "program" | "venue";

export type PreviewDesign = {
  homeStyle: HomeStyle;
  homeMenus: HomeMenus;
  accent: string;
  keyvisualUrl: string | null;
  defaultHomeBanner: "legacy" | "neutral";
  intro: string;
  showSchedule: boolean;
  showAnnouncements: boolean;
  showPrograms: boolean;
  showVenue: boolean;
  /** 추가 메뉴 (2026-12-16): the features that are off, the published modules and whether a place is entered, as the home reads them. */
  unavailableMenus: ConfigurableHomeMenu[];
  programs: HomeProgram[];
  venueFilled: boolean;
  rowState: HomeRowState;
  rankedVote: boolean;
  hasTimetable: boolean;
};

export type PreviewNotice = { id: string; title: string; body: string; pinned: boolean; color?: string; textColor?: string; editing: boolean; unpublished: boolean };
export type PreviewProgram = PublicProgramScheduleItem & { editing: boolean; unpublished: boolean };
export type PreviewVenue = { name: string; address: string; directions: string; contact: string; description: string; mapUrl: string | null; mapAlt: string; editing: boolean };

const SCREENS: Array<{ id: PreviewScreen; label: string }> = [
  { id: "home", label: "홈" },
  { id: "notice", label: "공지" },
  { id: "program", label: "일정" },
  { id: "venue", label: "장소" },
];

// Height of the scrolling screen inside the phone; the status and home rows come on top.
const PHONE_VIEWPORT = 700;
const RAIL_WIDTH = 300;

type Props = {
  // 게시된 참가자 화면 주소 (/event/슬러그). 「직접 눌러 보기」는 이 실제 화면을 폰 안에 그대로 띄운다.
  liveHref?: string;
  /** Why the real attendee view is not offered yet (an event not public yet). */
  liveNote?: string;
  eventName: string;
  eventDate: string;
  screen: PreviewScreen;
  onScreen: (screen: PreviewScreen) => void;
  editingScreen: Exclude<PreviewScreen, "home">;
  onEditScreen: (screen: Exclude<PreviewScreen, "home">) => void;
  // 수정한 화면 draws the published items plus the one being edited (outlined); 지금 참가자 화면 draws
  // only what attendees see, with no draft outline. 등록 후 is the home with a ticket, 첫 방문 without one.
  source: PreviewSource;
  canCompare: boolean;
  onSource: (source: PreviewSource) => void;
  audience: PreviewAudience;
  onAudience: (audience: PreviewAudience) => void;
  design: PreviewDesign;
  notices: PreviewNotice[];
  programs: PreviewProgram[];
  venue: PreviewVenue | null;
  // Items saved as drafts that attendees cannot see yet, so an empty screen can say why it is empty.
  notPublished: { notice: number; program: number; venue: boolean };
  designHref: string;
  imageSrc: (fileId: string) => string;
  // "rail" sits beside the work; "stage" is the full view (the whole screen
  // on a phone) and fits the phone to the space it is given.
  mode?: "rail" | "stage";
  onExpand?: () => void;
  onClose?: () => void;
};

export default function ContentPhonePreview({ liveHref, liveNote, eventName, eventDate, screen, onScreen, editingScreen, onEditScreen, source, canCompare, onSource, audience, onAudience, design, notices, programs, venue, notPublished, designHref, imageSrc, mode = "rail", onExpand, onClose }: Props) {
  const stage = mode === "stage";
  // 직접 눌러 보기: 그림이 아니라 실제 참가자 화면. 홈의 칸을 누르고 공지를 열고 뒤로 가는 것까지 참가자와 같다.
  const [live, setLive] = useState(Boolean(liveHref));
  const hostRef = useRef<HTMLDivElement | null>(null);
  // Stage fit: on a real phone the screen fills the viewport edge to edge
  // (no frame); on larger screens the device simulator is drawn as large as
  // the width and height left over allow.
  const [fit, setFit] = useState<{ scale: number; height: number; bare: boolean; maxWidth: number } | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!stage || !host) return;
    const measure = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      const bare = window.innerWidth <= 768;
      const size = deviceSize("phone", undefined, PHONE_VIEWPORT);
      if (bare) setFit({ scale: width / 390, height: height / (width / 390), bare, maxWidth: width });
      else setFit({ scale: 1, height: size.height, bare, maxWidth: Math.max(220, Math.min(size.width * 1.1, width - 32, (height - 24) * (size.width / size.height))) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [stage]);
  const screenRef = useRef<HTMLDivElement | null>(null);
  const editingNotice = notices.find((item) => item.editing);
  const editingProgram = programs.find((item) => item.editing);
  const editingKey = editingNotice
    ? `notice:${editingNotice.id || "new"}`
    : editingProgram
      ? `program:${editingProgram.id || "new"}:${editingProgram.date}`
      : venue?.editing ? "venue" : "";
  useEffect(() => {
    const node = screenRef.current?.querySelector<HTMLElement>("[data-editing='true']");
    if (node && typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
  }, [screen, editingKey]);

  const background = screen === "home" ? design.homeStyle.backgroundColor : "#FFFFFF";
  // The same ground variables the attendee screens set (lib/home-surface), at the phone's viewport height.
  const frameStyle = { ...(screen === "home" ? homeSurfaceStyle(design.homeStyle) : {}), "--home-viewport-height": "700px" } as CSSProperties;
  // a1 (white ground, the 강조색 as the accent) unless the agency picked a ground color: what an attendee gets.
  const hidden = (flag: boolean) => (flag ? null : <AttendeeStateMessage kind="info" title="이 구역은 참가자 페이지에서 숨겨져 있어요." className={styles.stateNote}>참가자에게는 보이지 않습니다.</AttendeeStateMessage>);
  const empty = (title: string, waiting?: string) => waiting
    ? <AttendeeStateMessage kind="empty" title={waiting} className={styles.stateNote}>항목을 열어 「게시 검토」로 게시하면 참가자에게 보입니다.</AttendeeStateMessage>
    : <AttendeeStateMessage kind="empty" title={title} className={styles.stateNote} />;
  // Whose data the phone draws: the published items only, or those plus the draft being edited (U9).
  const basisLabel = source === "draft" && canCompare ? "작성 중인 내용 기준 미리보기" : "게시본 기준 미리보기";

  const scaled = stage && fit?.bare ? ({ "--phone-scale": fit.scale, "--phone-height": `${fit.height}px` } as CSSProperties) : undefined;
  const screenLabel = `참가자 ${SCREENS.find((item) => item.id === screen)?.label} 화면 미리보기`;
  const screenBody = (
    <>
        {screen === "home" ? (
          <div className={`${styles.home} ${attendeeHomeStyles.homePage}`}>
            <AttendeeHomeLanding
              eventName={eventName}
              hasTicket={audience === "registered"}
              keyvisual={design.keyvisualUrl}
              defaultHomeBanner={design.defaultHomeBanner}
              homeStyle={design.homeStyle}
              accent={design.accent}
              homeMenus={design.homeMenus}
              unavailable={[...design.unavailableMenus, ...(design.showAnnouncements ? [] : ["notice" as const])]}
              programs={design.programs}
              venueInfo={design.venueFilled && design.showVenue}
              {...design.rowState}
              programsOpen={design.showPrograms}
              hasTimetable={design.hasTimetable}
              rankedVote={design.rankedVote}
              hasPrograms={design.programs.length > 0}
              preview
              shortViewport
            />
          </div>
        ) : screen === "notice" && design.showAnnouncements && notices.length ? (
          // An attendee meets notices as stories (공지사항 tile), so the phone draws the one being edited that way.
          <AttendeeSurface color={design.accent}>
            <StoryStill
              stories={notices.map((item) => ({ id: item.id || "new", kind: "notice", title: item.title || "제목 없음", body: item.body, pinned: item.pinned, color: item.color, textColor: item.textColor }))}
              index={Math.max(0, notices.findIndex((item) => item.editing))}
              account={{ name: eventName || "공지", avatar: design.keyvisualUrl || null, imageSrc }}
              height={PHONE_VIEWPORT}
              footer={editingNotice?.unpublished ? <p className={styles.draftTag}>게시 전 · 초안 미리보기</p> : null}
            />
          </AttendeeSurface>
        ) : (
          <AttendeeSurface color={design.accent} className={styles.page}>
            <div className={publicStyles.guideBody}>
              <header className={publicStyles.guideHeader}><div><p className={publicStyles.eventName}>행사 안내</p><h2>{eventName}</h2></div></header>
              <div className={publicStyles.sections}>
                {screen === "notice" ? (
                  <GuideSection title="공지">
                    {hidden(design.showAnnouncements)}
                    {notices.length ? (
                      <GuideNoticeList
                        notices={notices.map((item) => ({
                          id: item.id,
                          title: item.title || "제목 없음",
                          body: item.body,
                          pinned: item.pinned,
                          color: item.color,
                          textColor: item.textColor,
                          editing: item.editing,
                          footer: item.editing && item.unpublished ? <p className={styles.draftTag}>게시 전 · 초안 미리보기</p> : null,
                        }))}
                        imageSrc={imageSrc}
                        editingClassName={styles.editing}
                      />
                    ) : empty("게시된 공지가 없습니다.", notPublished.notice ? `공지 ${notPublished.notice}건은 아직 게시 전입니다.` : undefined)}
                  </GuideSection>
                ) : null}
                {screen === "program" ? (
                  <GuideSection title="일정">
                    {hidden(design.showPrograms)}
                    {programs.length ? (
                      <div className={publicStyles.card}>
                        <PublicProgramSchedule key={editingKey} program={programs} eventDate={design.showSchedule ? eventDate : ""} preview />
                      </div>
                    ) : empty("게시된 일정이 없습니다.", notPublished.program ? `일정 ${notPublished.program}건은 아직 게시 전입니다.` : undefined)}
                  </GuideSection>
                ) : null}
                {screen === "venue" ? (
                  <GuideSection title="장소">
                    {hidden(design.showVenue)}
                    {venue && (venue.name || venue.address || venue.directions || venue.contact || venue.description || venue.mapUrl) ? (
                      <GuideVenueCard
                        name={venue.name}
                        address={venue.address ? <p className={styles.venueAddress}>{venue.address}</p> : null}
                        directions={venue.directions}
                        description={venue.description}
                        contact={venue.contact}
                        map={venue.mapUrl ? { src: venue.mapUrl, alt: venue.mapAlt } : null}
                        editing={venue.editing}
                        editingClassName={styles.editing}
                      />
                    ) : empty("게시된 장소 안내가 없습니다.", notPublished.venue ? "장소 안내는 아직 게시 전입니다." : undefined)}
                  </GuideSection>
                ) : null}
              </div>
            </div>
          </AttendeeSurface>
        )}
    </>
  );
  const liveBody = liveHref ? (
    <iframe
      key={liveHref}
      src={liveHref}
      title="참가자 화면 미리보기 (직접 눌러 볼 수 있어요)"
      data-live-preview
      style={{ display: "block", width: "100%", height: stage && fit ? `${fit.height}px` : `${PHONE_VIEWPORT}px`, border: 0, background: "#fff" }}
    />
  ) : null;
  const bodyEl = live && liveBody ? liveBody : screenBody;
  const bareEl = (
    <div className={styles.phone}>
      <div className={styles.viewport}>
        <div className={styles.screen} ref={screenRef} style={frameStyle} tabIndex={0} role="region" aria-label={screenLabel}>
          {bodyEl}
        </div>
      </div>
    </div>
  );
  const phoneEl = (
    <DeviceFrame
      variant="phone"
      viewportHeight={PHONE_VIEWPORT}
      maxDisplayWidth={stage ? fit?.maxWidth : RAIL_WIDTH}
      className={stage ? "" : styles.railPhone}
      chromeColor={background}
      scrollLabel={screenLabel}
      contentRef={screenRef}
      contentStyle={frameStyle}
    >
      {bodyEl}
    </DeviceFrame>
  );

  // Only the home screen differs between a first visit and a registered attendee; the guide pages are the same.
  const liveToggle = liveHref ? (
    <ProductButton type="button" variant={live ? "secondary" : "ghost"} className={styles.editEntry} aria-pressed={live} data-live-toggle onClick={() => setLive((value) => !value)}>
      {live ? "작성 중인 초안 보기 (그림)" : "참가자 화면 직접 눌러 보기"}
    </ProductButton>
  ) : null;
  const head = live ? null : (
    <PreviewHead
      source={source} onSource={onSource} canCompare={canCompare}
      audience={audience} onAudience={onAudience}
      audienceDisabled={screen === "home" ? undefined : "첫 방문과 등록 후는 홈 화면에서만 달라집니다."}
      onExpand={onExpand}
      compact={!stage}
      tone={stage ? "dark" : "light"}
    />
  );
  const screenTabs = live ? null : (
    <div className={styles.screenTabs} role="group" aria-label="미리볼 화면">
      {SCREENS.map((item) => (
        <button key={item.id} type="button" className={styles.screenTab} aria-pressed={screen === item.id} onClick={() => onScreen(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );

  const editEntry = live ? null : screen === "home" ? (
    <ProductLink variant="ghost" className={styles.editEntry} href={designHref}>홈 디자인 편집 ↗</ProductLink>
  ) : screen !== editingScreen ? (
    <ProductButton type="button" variant="ghost" className={styles.editEntry} onClick={() => onEditScreen(screen)}>{SCREENS.find((item) => item.id === screen)?.label} 편집 ↗</ProductButton>
  ) : null;

  if (stage) {
    return (
      <div className={`${styles.stage} ${fit?.bare ? styles.stageBare : ""}`}>
        <div className={styles.stageBar}>
          {head}
          <p className={styles.basis} data-preview-basis>{live ? "참가자 화면 (게시본)" : basisLabel}</p>
          {liveToggle}
          {screenTabs}
          {editEntry}
          <button type="button" className={styles.stageClose} onClick={onClose}>닫기</button>
        </div>
        <div className={styles.stageHost} ref={hostRef} style={scaled}>
          {fit ? (fit.bare ? bareEl : phoneEl) : null}
        </div>
      </div>
    );
  }

  return (
    <aside className={styles.rail} aria-label="참가자 폰 미리보기">
      <h2 className="sr-only">참가자 폰 미리보기</h2>
      {live ? null : (
      <label className={styles.previewSelect}>폰에 보일 화면
        <select aria-label="미리볼 화면" value={screen} onChange={(event) => onScreen(event.target.value as PreviewScreen)}>
          {SCREENS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      )}
      {editEntry}
      {head}
      <p className={styles.basis} data-preview-basis>{live ? "참가자 화면 (게시본) · 직접 눌러 보세요" : basisLabel}</p>
      {liveNote && !liveHref ? <p className={styles.basis} data-live-note>{liveNote}</p> : null}
      {liveToggle}
      {phoneEl}
      <p className="sr-only">
        <span className={styles.swatch} style={{ background }} aria-hidden="true" />
        <span>참가자 화면 디자인 반영 중</span>
        <ProductLink className={styles.themeLink} href={designHref}>바꾸기</ProductLink>
      </p>
    </aside>
  );
}
