"use client";

import { useEffect, useState } from "react";
import ProductLink from "../ui/ProductLink";
import styles from "../auth-entry.module.css";

// The way out of a signed-in account screen. Staff work from the assigned-desk hub, so for them the link
// names that destination (the same /api/auth/me role read the landing and the document footer use); the
// console link stays until the read says otherwise, and /console itself sends staff on to /staff.
export default function AccountBackLink() {
  const [staff, setStaff] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store", signal: controller.signal });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { user?: { role?: unknown } | null } | null;
        if (data?.user?.role === "STAFF") setStaff(true);
      } catch {
        // The console link stays.
      } finally {
        window.clearTimeout(timeoutId);
      }
    })();
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  return (
    <ProductLink className={styles.back} variant="ghost" href={staff ? "/staff" : "/console"}>
      {staff ? "← 현장 화면으로 돌아가기" : "← 콘솔로 돌아가기"}
    </ProductLink>
  );
}
