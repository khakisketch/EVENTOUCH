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
  return <>{children}<AttendeeSpotlight slug={slug} /><EventBottomTabs slug={slug} /></>;
}
