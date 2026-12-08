import type { Metadata } from "next";
import type { ReactNode } from "react";

// The address is a single-use bearer: keep it out of search indexes, out of link-following crawlers, and out of
// the Referer header of anything the page links to. A layout covers every state, including the not-found boundary.
export const metadata: Metadata = {
  title: "팀 초대 수락 · EVENTOUCH",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InviteLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
