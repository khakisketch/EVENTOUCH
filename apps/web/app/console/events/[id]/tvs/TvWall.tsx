"use client";

// 라이브 화면 (owner 2026-12-30: "2번으로 하자"): 모든 TV에 지금 나오는 것을 한 창에서 본다. 옆 모니터에 켜 두거나 휴대폰으로 들고 다닌다.
// 여기에서도 TV를 더하고 지우고, 만들어 둔 이벤트·공지사항을 그 TV에 띄우고 내린다(owner 2026-12-31). 만들기와 꾸미기는 콘솔에서 한다.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { loginHrefForLocation } from "../../../../auth-redirect";
import { OrganizationContextNotice } from "../../../../OrganizationSwitcher";
import OperatorReceiptRecovery from "../../../../ui/OperatorReceiptRecovery";
import ProductButton from "../../../../ui/ProductButton";
import { SESSION_EXPIRED_EVENT } from "../../../../../lib/console-api";
import { useOperatorContextSnapshot } from "../../../../../lib/use-operator-context";
import { useScreenWakeLock } from "../../../../../lib/use-screen-wake-lock";
import { DialogsHeldContext } from "../../../console-ui/ConsoleDialog";
import { PlusIcon } from "../../../console-ui/ConsoleIcons";
import RowMenu from "../../../console-ui/RowMenu";
import { useConsoleLeaveConfirmation } from "../../../console-draft-guard";
import { ScreenFrame, screenSrc } from "../to-screen/TvPreview";
import { useFreshTvs } from "../to-screen/use-fresh-tvs";
import { useTvs } from "../to-screen/use-tvs";
import WallFlow, { type WallAct } from "./WallFlow";
import { WALL_GAP, WALL_WORDS, pressWords, wallLayout, wallPresses, wallTvs, type WallPress, type WallTv } from "./tv-wall-model";
import styles from "./tv-wall.module.css";

export default function TvWall({ eventId }: { eventId: string }) {
  const router = useRouter();
  const tvs = useTvs(eventId);
  const { view, read } = tvs;
  const { fresh, add: opened } = useFreshTvs(tvs);
  const [act, setAct] = useState<WallAct | null>(null);
  const organization = useOperatorContextSnapshot();
  const confirmLeave = useConsoleLeaveConfirmation();
  // 행사 내내 켜 두는 창이라 화면이 저절로 꺼지지 않게 한다.
  useScreenWakeLock(true);
  // 메뉴 틀 밖이라 로그인이 끝난 신호를 여기서 듣는다.
  useEffect(() => {
    const toLogin = () => router.replace(loginHrefForLocation(window.location.pathname, window.location.search));
    window.addEventListener(SESSION_EXPIRED_EVENT, toLogin);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, toLogin);
  }, [router]);
  const eventName = view?.event.name ?? "";
  useEffect(() => { if (eventName) document.title = `라이브 · ${eventName}`; }, [eventName]);

  const area = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const node = area.current;
    if (!node) return;
    // 아래 여백까지 빼고 창에 남은 자리. 문서 높이로 재면 휴대폰의 주소 줄이 숨어도 칸이 흔들리지 않는다.
    const measure = () => setRoom({ width: node.clientWidth, height: document.documentElement.clientHeight - node.offsetTop - parseFloat(getComputedStyle(node.parentElement ?? node).paddingBlockEnd) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  // 창을 닫으면 방금 다룬 TV로 돌아온다. 새로 연결한 TV는 휴대폰에서 맨 아래에 생기고, 누른 버튼은 다른 버튼으로 바뀌었을 수 있다.
  const handled = useRef("");
  useEffect(() => {
    if (act) { handled.current = act.at === "add" ? "" : act.key; return; }
    const tile = handled.current ? area.current?.querySelector(`[data-tv="${CSS.escape(handled.current)}"]`) : null;
    handled.current = "";
    if (tile && !tile.contains(document.activeElement)) tile.querySelector("button")?.focus();
  }, [act]);

  const wall = view ? wallTvs(view, fresh) : [];
  const off = wall.filter((tv) => tv.state === "lost" || tv.state === "never").length;
  const live = view !== null && read === "ready";
  const { columns, tile, scrolls } = wallLayout(wall.length, room?.width ?? 0, room?.height ?? 0);
  const state = !live ? (view ? "연결을 확인하고 있습니다" : "") : off ? `TV ${off}대 끊김` : wall.length ? `TV ${wall.length}대 연결됨` : "";
  // 보관한 행사에서는 아무것도 바꿀 수 없고, 끝난 행사에는 TV를 새로 연결할 수 없다.
  const stage = view?.event.stage ?? "";
  const ended = stage === "ENDED";
  const canEdit = view?.canEdit === true && stage !== "ARCHIVED" && read !== "forbidden";
  const canAdd = canEdit && !ended;
  const empty = wall.length ? "" : read === "forbidden" ? "이 행사의 화면을 볼 권한이 없습니다. 담당 운영자에게 요청하세요."
    : view ? `아직 연결한 TV가 없습니다.${canAdd ? " TV를 추가하면 여기에서 보고, 만든 이벤트를 띄울 수 있습니다." : ""}` : read === "error" ? "TV를 불러오지 못했습니다. 잠시 뒤 저절로 다시 불러옵니다." : "TV를 불러오고 있습니다.";
  const add = canAdd ? <ProductButton type="button" variant={wall.length ? "secondary" : "primary"} icon={<PlusIcon />} aria-haspopup="dialog" onClick={() => setAct({ at: "add" })} data-wall-add="">TV 추가</ProductButton> : null;
  return (
    <>
      <main id="main-content" tabIndex={-1} className={styles.wall} data-tv-wall="" data-scrolls={scrolls || undefined}
        style={{ "--columns": columns, "--tile": `${tile}px`, "--gap": `${WALL_GAP}px`, "--words": `${WALL_WORDS}px` } as CSSProperties}>
        <header className={styles.head}>
          <h1><span className={styles.live} data-on={live || undefined}>라이브</span> <span className={styles.event}>{eventName}</span></h1>
          <p className={styles.state} data-off={(live && off > 0) || undefined} role="status">{state}</p>
          {wall.length ? add : null}
        </header>
        <div className={styles.notes}>
          <OrganizationContextNotice confirmLeave={confirmLeave} />
          <OperatorReceiptRecovery currentEventId={eventId} currentEventName={eventName} />
        </div>
        <div ref={area} className={styles.area}>
          {empty ? <div className={styles.empty}><p>{empty}</p>{add}</div> : null}
          {wall.length && room ? (
            <ul className={styles.tvs} aria-label="TV">
              {wall.map((tv) => (
                <li key={tv.key} data-tv={tv.key} data-off={tv.state === "lost" || tv.state === "never" || undefined}>
                  <div className={styles.glass} data-dark={!tv.on || undefined} aria-hidden={tv.on || undefined}>{tv.on ? <ScreenFrame src={screenSrc(eventId, view?.event.slug ?? "", tv.id)} /> : <p>{tv.why}</p>}</div>
                  <div className={styles.under}>
                    <p className={styles.words}><b>{tv.name}</b><span>{tv.now}</span></p>
                    {canEdit ? <Presses tv={tv} ended={ended} onPress={(at) => setAct({ at, key: tv.key, air: tv.air })} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </main>
      {/* 창은 어두운 바탕 밖에 둔다: 안에 두면 글자색을 물려받는다. */}
      <DialogsHeldContext.Provider value={organization.changed}>
        {act ? <WallFlow eventId={eventId} act={act} setAct={setAct} wall={wall} tvs={tvs} onFresh={opened} /> : null}
      </DialogsHeldContext.Provider>
    </>
  );
}

/** 지금 할 일 하나는 버튼으로, 나머지는 ⋯ 안에. */
function Presses({ tv, ended, onPress }: { tv: WallTv; ended: boolean; onPress: (press: WallPress) => void }) {
  const { shown, more } = wallPresses(tv, ended);
  return (
    <div className={styles.presses}>
      {shown.map((item) => <ProductButton key={item} type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${tv.name} ${pressWords(item, tv)}`} onClick={() => onPress(item)}>{pressWords(item, tv)}</ProductButton>)}
      {more.length ? <RowMenu name={tv.name} items={more.map((item) => ({ key: item, label: pressWords(item, tv), danger: item === "remove", onSelect: () => onPress(item) }))} /> : null}
    </div>
  );
}
