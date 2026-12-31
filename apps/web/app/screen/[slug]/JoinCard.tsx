"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import QRCode from "react-qr-code";
import stageStyles from "./board-stage.module.css";

// The attendee page address the screen asks the room to scan. The configured
// public base (EVENTOUCH_PUBLIC_URL, passed from the server page) wins; without
// it the address this screen is open on is used, the same fallback the console's
// attendee guide QR takes.
export function attendeePageUrl(origin: string, slug: string): string {
  if (!origin) return "";
  try {
    return new URL(`${origin.replace(/\/+$/, "")}/event/${encodeURIComponent(slug)}`).href;
  } catch {
    return "";
  }
}

// Without EVENTOUCH_PUBLIC_URL the QR carries this screen's own address. On a venue network
// that is often a private address guests' phones cannot open, so the card retains a warning.
export function isInternalOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host === "[::1]" || host.endsWith(".local") ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u.test(host);
  } catch {
    return false;
  }
}

// A QR that cannot be drawn must never take the scene down with it: the
// boundary renders nothing, so the board shows exactly what it showed before.
class JoinCardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

// purpose "page": the scene no longer takes part from a phone (a revealed quiz), so the
// card only opens the event page.
export default function JoinCard({
  slug,
  publicBase = null,
  purpose = "join",
}: {
  slug: string;
  publicBase?: string | null;
  purpose?: "join" | "page";
}) {
  const [origin, setOrigin] = useState(publicBase ?? "");
  useEffect(() => {
    setOrigin(publicBase ?? window.location.origin);
  }, [publicBase]);
  const url = attendeePageUrl(origin, slug);
  // Until the address is known there is no card, not an empty one.
  if (!url) return null;
  const shown = url.replace(/^https?:\/\//u, "");
  const unconfigured = !publicBase && isInternalOrigin(origin);
  return (
    <JoinCardBoundary>
      <div className={stageStyles.joinCard} role="group" aria-label={purpose === "page" ? "행사 페이지 안내" : "참여 안내"}>
        <QRCode className={stageStyles.joinQr} value={url} size={256} level="M" title="참가자 페이지 QR" />
        {purpose === "page"
          ? <strong>휴대폰 카메라로 <br />스캔해 행사 페이지 열기</strong>
          : <strong>휴대폰 카메라로 <br />스캔해 참여하세요</strong>}
        {purpose === "join" ? <small className={stageStyles.joinHint}>또는 홈에서 「프로그램」 선택</small> : null}
        <small>{shown}</small>
        {unconfigured ? (
          <small role="status" className={stageStyles.joinWarn}>공개 주소가 설정되지 않아 이 QR이 휴대폰에서 열리지 않을 수 있습니다.</small>
        ) : null}
      </div>
    </JoinCardBoundary>
  );
}
