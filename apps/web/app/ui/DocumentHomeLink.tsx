"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// The footer's way back from /help, /terms and /privacy. A signed-in operator opening "/" is sent straight to the
// console, so the link names that destination for them (E-23); everyone else sees the public landing link.
// The session read is only a label: if it fails or is slow, the landing link stays.
export default function DocumentHomeLink() {
  const [destination, setDestination] = useState<{ href: string; label: string }>({ href: "/", label: "EVENTOUCH 소개로" });

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store", signal: controller.signal });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { user?: { role?: unknown } | null } | null;
        const role = data?.user?.role;
        if (!role) return;
        setDestination(role === "STAFF" ? { href: "/staff", label: "현장 화면으로" } : { href: "/console", label: "콘솔로" });
      } catch {
        // Public document page: keep the landing link.
      } finally {
        window.clearTimeout(timeoutId);
      }
    })();
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  return <Link href={destination.href}>{destination.label}</Link>;
}
