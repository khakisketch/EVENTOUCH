"use client";

import { useParams } from "next/navigation";
import RuntimeRecovery from "../RuntimeRecovery";

// Route boundary for /console/*: a failed segment keeps the console shell
// (navigation, event rail) instead of dropping to the root fallback. Recovery
// stays explicit — no automatic retry and no command replay.
export default function ConsoleError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const params = useParams();
  const eventId = typeof params?.id === "string" ? params.id : "";
  return <RuntimeRecovery error={error} retry={retry} landmark="region"
    back={eventId
      ? { href: `/console/events/${encodeURIComponent(eventId)}`, label: "참가자 현황으로" }
      : { href: "/console", label: "행사 목록으로" }} />;
}
