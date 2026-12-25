"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./landing.module.css";
import ProductPreview from "./ProductPreview";
import sec from "./landing-sections.module.css";
import LandingPlay from "./LandingPlay";
import LandingInquiry, { EVENT_KINDS, type EventKind } from "./LandingInquiry";
import cta from "./landing-contact.module.css";
import LandingPageDemo from "./LandingPageDemo";
import LandingCompare from "./LandingCompare";
import { LandingIcon } from "./LandingIcons";
import { Reveal } from "./LandingMotion";

// Service entry: signed-in operators return to their work surface, everyone
// else sees the public landing. Attendees enter through their event link.
// Inquiries leave through the visitor's own mail app (LandingInquiry); this site
// has no inquiry server and stores nothing.
const AUDIENCE = [
  { icon: "seminar", title: "컨퍼런스·세미나", text: "사전 등록부터 현장 입장까지 한 흐름으로 운영합니다." },
  { icon: "door", title: "입장 통제·사전 승인 행사", text: "QR·명단 검색으로 입장을 기록하고, 이미 입장한 티켓은 현장에서 바로 알려 줍니다." },
  { icon: "repeat", title: "반복 교육·설명회", text: "같은 틀을 복사해 매번 운영하고, 결과는 행사마다 따로 보관합니다." },
] as const;

const STEPS = [
  { icon: "mail", title: "도입 문의", text: "종류·일정·규모를 적어 보내면 맞는 운영 방식을 제안합니다." },
  { icon: "setup", title: "행사 세팅", text: "행사 생성·신청 항목·명단 준비를 함께 구성합니다." },
  { icon: "door", title: "현장 운영", text: "현장 체크인부터 추첨까지 한곳에서 운영합니다." },
] as const;

function openDetails(id: string) {
  const target = id ? document.getElementById(id) : null;
  if (target instanceof HTMLDetailsElement) target.open = true;
}

export default function Home() {
  const router = useRouter();
  const [inquiry, setInquiry] = useState<{ open: boolean; kind: EventKind | null }>({ open: false, kind: null });
  const openInquiry = (kind: EventKind | null = null) => setInquiry({ open: true, kind });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);

    async function restoreSession() {
      try {
        const res = await fetch("/api/auth/me", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;

        const data = (await res.json().catch(() => null)) as {
          user?: { role?: unknown } | null;
        } | null;
        if (cancelled) return;

        const role = data?.user?.role;
        if (!role) return;
        router.replace(role === "STAFF" ? "/staff" : "/console");
      } catch {
        // This is a public entry surface: keep it usable if session lookup fails.
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    void restoreSession();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [router]);

  // A link to a <details> scrolls to it but does not open it, so open the FAQ item a #fragment names.
  useEffect(() => {
    const openFromHash = () => openDetails(decodeURIComponent(window.location.hash.slice(1)));
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/">
          <span className={styles.brandName}>EVENTOUCH</span>
          <span className={styles.brandDescription}>행사 운영 워크스페이스</span>
        </Link>
        <Link className={styles.loginLink} href="/login">로그인</Link>
        <button type="button" className={styles.headerCta} aria-haspopup="dialog" onClick={() => openInquiry()}>도입 문의</button>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="home-title">
          <div className={styles.heroCopy}>
            <h1 className={styles.heroTitle} id="home-title">
              <span>행사 운영을</span>
              <span>모집부터 결과까지</span>
              <span>한 흐름으로.</span>
            </h1>
            <p className={styles.heroDescription}>
              QR 입장, 실시간 현황, 추첨과 룰렛까지.
            </p>
            <div className={styles.heroActions}>
              <button type="button" className={styles.primaryAction} aria-haspopup="dialog" onClick={() => openInquiry()}>
                도입 문의하기
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                  <path d="M4 10h11M10 4l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <a className={styles.secondaryAction} href="#journey">직접 눌러 보기 ↓</a>
            </div>
          </div>

          {/* One still scene instead of three rotating tabs: the operator's live count with the
              attendee's ticket laid over it. Nothing moves on its own. */}
          <div className={styles.heroMedia}>
            <div className={styles.heroScene}>
              <section className={styles.consoleEvidence} aria-label="운영자 화면 구성 예시">
                <div className={styles.windowBar} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <span>행사 홈</span>
                </div>
                <ProductPreview variant="live" />
              </section>
              <div className={styles.heroPhone}><ProductPreview variant="ticket" /></div>
            </div>
          </div>

          {/* Three reasons to keep reading; the limits (messaging setup, no customer portal) are answered in the FAQ below. */}
          <ul className={styles.factStrip} aria-label="핵심 강점">
            <li><a href="#faq-install" onClick={() => openDetails("faq-install")}><strong>앱 설치 없이</strong><span>링크 하나로 신청부터 티켓까지</span></a></li>
            <li><a href="#play-checkin"><strong>QR 한 번에</strong><span>입장 확인과 기록이 끝납니다</span></a></li>
            <li><a href="#journey"><strong>추첨까지 한곳에</strong><span>무대 럭키드로우와 룰렛으로 객석이 반응합니다</span></a></li>
          </ul>
        </section>

        <section className={sec.section} id="journey" aria-labelledby="play-title">
          <Reveal className={sec.heading}>
            <p className={sec.eyebrow}>행사 당일</p>
            <h2 id="play-title">직접 눌러 보세요.</h2>
            <p>모두가 보는 무대 럭키드로우, 각자 돌리는 룰렛, QR 한 번의 체크인.</p>
          </Reveal>
          <LandingPlay />
        </section>

        <section className={`${sec.section} ${sec.bandTint}`} id="attendee-page" aria-labelledby="demo-title">
          <Reveal className={sec.heading}>
            <p className={sec.eyebrow}>참가자 페이지</p>
            <h2 id="demo-title">행사마다 다른 얼굴, 링크는 하나.</h2>
            <p>앱 설치 없이 행사 링크 하나로 신청·티켓·참여까지. 눌러서 바꿔 보세요.</p>
          </Reveal>
          <Reveal delay={120}>
            <LandingPageDemo />
          </Reveal>
        </section>

        <section className={sec.section} aria-labelledby="compare-title">
          <Reveal className={sec.heading}>
            <p className={sec.eyebrow}>기존 방식과 비교</p>
            <h2 id="compare-title">엑셀·종이 명단과 무엇이 다른가요.</h2>
            <p>행사 당일의 네 가지 일로 비교했습니다. 전환을 눌러 보세요.</p>
          </Reveal>
          <Reveal delay={120}>
            <LandingCompare />
          </Reveal>
        </section>

        <section className={sec.section} aria-labelledby="audience-title">
          <Reveal className={sec.heading}>
            <p className={sec.eyebrow}>이런 행사에</p>
            <h2 id="audience-title">신청·입장·안내가 엇갈리기 시작하는 규모부터.</h2>
          </Reveal>
          <ul className={sec.audience}>
            {AUDIENCE.map((item, i) => (
              <li key={item.title}>
                <Reveal className={sec.audienceCard} delay={i * 90}>
                  <span className={sec.audienceIcon}><LandingIcon name={item.icon} size={22} /></span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </Reveal>
              </li>
            ))}
            <li>
              <Reveal className={`${sec.audienceCard} ${sec.audienceOff}`} delay={270}>
                <h3>맞지 않는 경우</h3>
                <p>열 명 남짓한 내부 모임은 엑셀로 충분합니다. 그런 행사에는 권하지 않습니다.</p>
              </Reveal>
            </li>
          </ul>
        </section>

        <section className={sec.section} aria-labelledby="steps-title">
          <Reveal className={sec.heading}>
            <p className={sec.eyebrow}>도입 절차</p>
            <h2 id="steps-title">도입은 세 단계로 진행합니다.</h2>
            <p>행사 종류와 일정을 먼저 듣고, 행사 세팅은 함께 구성합니다.</p>
          </Reveal>
          <ol className={sec.steps}>
            {STEPS.map((item, i) => (
              <li key={item.title}>
                <Reveal className={sec.stepCard} delay={i * 110}>
                  <span className={sec.stepNode}><LandingIcon name={item.icon} size={22} /><b>{i + 1}</b></span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </Reveal>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${sec.section} ${sec.faq}`} id="faq" aria-labelledby="faq-title">
          <Reveal className={sec.faqIntro}>
            <p className={sec.eyebrow}>확인 사항</p>
            <h2 id="faq-title">도입 전에 확인해 주세요.</h2>
            <p>가장 많이 묻는 세 가지를 먼저 답해 둡니다.</p>
          </Reveal>
          <Reveal className={sec.faqList} delay={100}>
            <details className={styles.faqItem} id="faq-install">
              <summary>참가자는 앱을 설치해야 하나요?</summary>
              <p>아니요. 행사별 링크에서 신청하고 모바일 웹 티켓으로 입장 정보를 확인합니다.</p>
            </details>
            <details className={styles.faqItem} id="faq-sms">
              <summary>문자·알림톡을 실제로 발송할 수 있나요?</summary>
              <p>실제 발송은 발송 연결과 발신번호가 준비된 경우에만 시도합니다. 알림톡에는 승인된 템플릿이 필요합니다. 모의 발송이나 미연동 상태에서는 실제로 전달되지 않으며, 처리 결과는 운영 화면에서 확인할 수 있습니다.</p>
            </details>
            <details className={styles.faqItem} id="faq-portal">
              <summary>고객사 담당자도 로그인해 사용할 수 있나요?</summary>
              <p>고객사 포털은 제공하지 않습니다. 고객사 정보는 행사를 운영하는 조직이 내부 기록으로 관리합니다.</p>
            </details>
          </Reveal>
        </section>

        <section className={`${cta.contact} ${sec.contact}`} id="contact" aria-labelledby="contact-title">
          <Reveal className={cta.copy}>
            <h2 id="contact-title">다음 행사,<br />같이 준비해 볼까요?</h2>
            <p>행사 종류만 골라 주세요. 맞는 운영 방식을 제안합니다.</p>
            <button type="button" className={cta.primary} aria-haspopup="dialog" onClick={() => openInquiry()}>
              도입 문의하기
              <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M4 10h11M10 4l6 6-6 6" /></svg>
            </button>
          </Reveal>
          <Reveal className={cta.kinds} delay={120}>
            <p id="contact-kinds">어떤 행사를 준비하세요?</p>
            <ul aria-labelledby="contact-kinds">
              {EVENT_KINDS.map((kind) => (
                <li key={kind}>
                  <button type="button" aria-haspopup="dialog" onClick={() => openInquiry(kind)}>
                    {kind}
                    <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M4 10h11M10 4l6 6-6 6" /></svg>
                  </button>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>EVENTOUCH · 행사 운영 워크스페이스</span>
        <nav className={styles.footerLinks} aria-label="서비스 안내">
          <Link href="/login">로그인</Link>
          <Link href="/help">도움말·문의</Link>
          <Link href="/terms">이용약관</Link>
          <Link href="/privacy">개인정보처리방침</Link>
        </nav>
      </footer>

      <nav className={styles.mobileCta} aria-label="모바일 도입 문의">
        <button type="button" aria-haspopup="dialog" onClick={() => openInquiry()}>도입 문의하기</button>
      </nav>

      <LandingInquiry open={inquiry.open} kind={inquiry.kind} onClose={() => setInquiry({ open: false, kind: null })} />
    </div>
  );
}
