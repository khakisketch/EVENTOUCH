import type { Metadata } from "next";
import type { ReactNode } from "react";
import { loadEventMetadata } from "./event-metadata";
import AttendeeSpotlight from "./AttendeeSpotlight";
import EventBottomTabs from "./EventBottomTabs";

// Every attendee page of an event (guide, application, ticket, home, engage)
// shares its name, date and banner as the link preview. The event's own data is
// the same public read the page makes, so a fetch is shared within the request.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return loadEventMetadata(slug);
}

export default async function EventLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // 지금 진행 중인 이벤트(운영자가 참가자 휴대폰에 실행한 것)는 맨 위에 바로 뜬다(2026-12-22).
  return <><AttendeeSpotlight slug={slug} />{children}<EventBottomTabs slug={slug} /></>;
}
