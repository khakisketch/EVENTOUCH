"use client";

import { useEffect, useRef } from "react";

// Placed inside a <details id>: opens it when the page is entered with #id (the ticket's 「오시는 길」 link)
// and scrolls it into view, so the link lands on the opened place instead of a closed row.
export default function OpenOnHash({ id }: { id: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    function open() {
      if (window.location.hash !== `#${id}`) return;
      const details = marker.current?.closest("details");
      if (!details) return;
      details.open = true;
      // Opening grows the page under the browser's own jump to the hash, which can leave the place's summary above or below the
      // screen: put the summary (the place's name, the row the visitor asked for) at the top once the layout has settled.
      const summary = details.querySelector("summary") ?? details;
      const place = () => summary.scrollIntoView({ block: "start" });
      place();
      window.requestAnimationFrame(() => { place(); window.setTimeout(place, 150); });
    }
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [id]);
  return <span ref={marker} hidden />;
}
