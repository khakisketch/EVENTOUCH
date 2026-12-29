"use client";

// 참가자 휴대폰의 홈을 실제 화면 부품(AttendeeHomeLanding)으로 그린다. 행사 설정에서는 줄 번호가 휴대폰의 어느 자리인지도 함께 보인다.

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import AttendeeHomeLanding from "../../../../event/[slug]/home/AttendeeHomeLanding";
import home from "../../../../event/[slug]/home/home.module.css";
import { normalizeHomeImage, normalizeHomeStyle, type HomeStyle } from "../../../../../lib/attendee-home";
import { featureUnavailableMenus, publishedPrograms } from "../../../../../lib/attendee-home-extras";
import { normalizeHomeMenus, type ConfigurableHomeMenu, type HomeMenus } from "../../../../../lib/attendee-home-menus";
import { homeLook } from "../../../../../lib/attendee-look";
import { homeChromeColor, homeSurfaceStyle } from "../../../../../lib/home-surface";
import DeviceFrame from "../../../console-ui/DeviceFrame";
import { eventFileUrl } from "../event-files";
import styles from "./setup.module.css";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const HEIGHT = 700;

export type PhoneDesign = {
  homeStyle: HomeStyle; homeMenus: HomeMenus; accent: string; image: string | null; neutral: boolean;
  unavailable: ConfigurableHomeMenu[]; hasPrograms: boolean; rankedVote: boolean; /** 행사 일시 보기. */ showDay: boolean;
};

/** 저장된 휴대폰 꾸미기. 한 번도 저장하지 않은 행사는 서버와 같은 처음 값을 쓴다. */
export function phoneDesign(eventId: string, event: Loose, workspace: Loose, which: "draft" | "published"): PhoneDesign {
  const page = record(workspace.pageExperience);
  const source = record(page[which] ?? page.published ?? page.draft);
  const image = normalizeHomeImage(Object.hasOwn(source, "keyvisual") ? source.keyvisual : record(workspace.branding).keyvisual);
  const features = new Set(Array.isArray(event.features) ? event.features.filter((item): item is string => typeof item === "string") : []);
  return {
    homeStyle: normalizeHomeStyle(source.homeStyle), homeMenus: normalizeHomeMenus(source.homeMenus), accent: text(source.accent) || "#E76D26",
    image: image?.fileId ? eventFileUrl(eventId, image.fileId) : image?.data ?? null, neutral: workspace.defaultHomeBanner === "neutral",
    unavailable: [...featureUnavailableMenus(features), ...(source.showAnnouncements === false ? ["notice" as const] : [])],
    hasPrograms: publishedPrograms(workspace.modules, features).length > 0, showDay: source.showSchedule !== false,
    rankedVote: Array.isArray(workspace.teams) && workspace.teams.some((team) => text(record(team).id) !== "" && text(record(team).name) !== ""),
  };
}

type Mark = { key: string; x: number; y: number; label: string };
type Ring = { key: string; x: number; y: number; w: number; h: number };
/** 줄 번호가 가리키는 자리: 배너(2), 행사 이름과 날짜(1), 행사 안내 줄(3·4), 공지사항 줄(5). */
const PLACES: { target: string; numbers: string[]; ring?: boolean; inside?: boolean }[] = [
  { target: "[data-layout] > section", numbers: ["2"], inside: true },
  { target: "[data-home-guide]", numbers: ["1"] },
  { target: "[data-home-tile=guide]", numbers: ["3", "4"], ring: true },
  { target: "[data-home-tile=notice]", numbers: ["5"], ring: true },
];

export default function SetupPhone({ design, eventName, event, workspace, width, numbered = false, label }: {
  design: PhoneDesign; eventName: string; event: Loose; workspace: Loose; width: number; numbered?: boolean; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState<{ numbers: Mark[]; rings: Ring[] }>({ numbers: [], rings: [] });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!numbered || !root) return;
    const measure = () => {
      const box = root.getBoundingClientRect();
      const scale = box.width / (root.offsetWidth || 1) || 1;
      const numbers: Mark[] = [];
      const rings: Ring[] = [];
      for (const place of PLACES) {
        const found = root.querySelector(place.target)?.getBoundingClientRect();
        if (!found) continue;
        const at = { x: (found.left - box.left) / scale, y: (found.top - box.top) / scale, w: found.width / scale, h: found.height / scale };
        if (place.ring) rings.push({ key: place.target, ...at });
        place.numbers.forEach((number, index) => numbers.push({ key: number, label: number, x: at.x + (place.inside ? 16 : -4) + index * 40, y: at.y + (place.inside ? 16 : -10) }));
      }
      setMarks({ numbers, rings });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [numbered, design]);
  const notices = Array.isArray(workspace.notices) ? workspace.notices.map(record).filter((item) => item.published === true) : [];
  const ground = { ...homeSurfaceStyle(design.homeStyle), "--home-viewport-height": `${HEIGHT}px` } as CSSProperties;
  return (
    <DeviceFrame variant="phone" viewportHeight={HEIGHT} maxDisplayWidth={width} chromeColor={homeChromeColor(design.homeStyle)} scrollLabel={label} contentStyle={ground}>
      <div ref={ref} className={styles.phoneRoot}>
        <div className={home.homePage} data-attendee-mode={homeLook(design.homeStyle, design.accent).mode} data-home-view="home">
          <AttendeeHomeLanding eventName={eventName} hasTicket keyvisual={design.image} defaultHomeBanner={design.neutral ? "neutral" : "legacy"} homeStyle={design.homeStyle} accent={design.accent} homeMenus={design.homeMenus}
            unavailable={design.unavailable} rankedVote={design.rankedVote} hasPrograms={design.hasPrograms} showDay={design.showDay}
            event={{ date: text(event.date) || null, start: text(event.start) || null, end: text(event.end) || null }}
            notices={notices.map((item) => ({ id: text(item.id), title: text(item.title), body: text(item.body), pinned: item.pinned === true, at: text(item.at) }))} preview shortViewport />
        </div>
        {marks.rings.map((ring) => <i key={ring.key} className={styles.ring} aria-hidden="true" style={{ insetInlineStart: ring.x, insetBlockStart: ring.y, inlineSize: ring.w, blockSize: ring.h }} />)}
        {marks.numbers.map((mark) => <i key={mark.key} className={styles.phoneNumber} aria-hidden="true" style={{ insetInlineStart: mark.x, insetBlockStart: mark.y }}>{mark.label}</i>)}
      </div>
    </DeviceFrame>
  );
}
