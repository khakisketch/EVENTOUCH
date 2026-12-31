"use client";

// 「어느 화면에 띄울까요?」: 참가자 휴대폰과 TV를 함께 고른다. TV를 연결하고, 고치고, 지우는 것도 여기서 이어 한다(「라이브 화면」과 같은 조각을 쓴다).
// 이벤트·공지사항·입장·퇴장이 모두 이 화면을 쓴다. 무엇을 보낼지는 부르는 쪽이 정한다.

import { useRef, useState } from "react";
import StepDialog from "../../../console-ui/StepDialog";
import { StepAdd, StepChoice, StepNote } from "../../../console-ui/StepParts";
import { defaultTargets, targetKey, type Target } from "../live-board/live-board-model";
import type { ConsoleScreen } from "../programs/screens-model";
import ConnectTv from "./ConnectTv";
import TvEdit from "./TvEdit";
import { MAIN_NAME, PHONES_NAME, contentWords, quotedObject, tvState } from "./to-screen-model";
import { useFreshTvs } from "./use-fresh-tvs";
import type { Tvs } from "./use-tvs";
import styles from "./to-screen.module.css";

type Stage = { at: "where" | "connect" | "list" } | { at: "lost" | "swap" | "tv" | "remove"; id: string };

export default function WhereStep({ eventId, title, fresh = false, progress, phoneNote, phoneFixed = false, tv: wanted = true, ended = false, mainOn = false, mainNow = "기본 화면", tvs, workspace, already = [], busy = false, error = "", canEditTvs = true, startAt, onLaunch, onLater, onBack, onClose }: {
  eventId: string; title: string;
  /** 방금 만들어 저장했으면 「저장했습니다」라고 말하고 「나중에 띄우기」를 준다. */ fresh?: boolean; progress?: number;
  /** 참가자 휴대폰에도 띄울 수 있을 때 그 줄의 설명. */ phoneNote?: string; /** 휴대폰에는 늘 올라간다(공지사항). */ phoneFixed?: boolean;
  tv?: boolean; /** 끝난 행사: TV에는 「행사가 종료되었습니다」만 나온다. */ ended?: boolean; mainOn?: boolean; mainNow?: string;
  tvs: Tvs; workspace: Record<string, unknown> | null;
  /** 이미 나오고 있는 화면. 다시 고를 필요가 없다. */ already?: Target[];
  busy?: boolean; error?: string; canEditTvs?: boolean;
  /** 끊긴 TV를 고치러 왔으면 그 TV. */ startAt?: string;
  onLaunch: (targets: Target[]) => void; onLater?: () => void; onBack?: () => void; onClose: () => void;
}) {
  const tv = wanted && !ended;
  const [stage, setStage] = useState<Stage>(startAt && !ended ? { at: "swap", id: startAt } : { at: "where" });
  const [picked, setPicked] = useState<Target[] | null>(null);
  /** 손으로 고른 화면. 창이 미리 골라 둔 것은 여기 없다. */
  const byHand = useRef(new Set<string>());
  const { fresh: fresher, add: opened } = useFreshTvs(tvs);

  const live = tvs.list.filter((screen) => tvState(screen) !== "cut");
  const allowed: Target[] = [
    ...(phoneNote ? [{ kind: "phones" as const }] : []), ...(tv && mainOn ? [{ kind: "main" as const }] : []),
    ...(tv ? live.map((screen) => ({ kind: "screen" as const, id: screen.id })) : []),
  ];
  const shown = new Set(already.map(targetKey));
  const open = allowed.filter((item) => !shown.has(targetKey(item)));
  const lost = live.filter((screen) => tvState(screen) !== "on").map((screen) => screen.id);
  const chosen = (picked ?? defaultTargets(open, lost)).filter((item) => open.some((other) => targetKey(other) === targetKey(item)));
  const has = (target: Target) => chosen.some((item) => targetKey(item) === targetKey(target));
  /** targets를 고르거나(on) 뺀다. 나머지는 그대로다. */
  const pick = (targets: Target[], on: boolean) => {
    const keys = targets.map(targetKey);
    for (const key of keys) { if (on) byHand.current.add(key); else byHand.current.delete(key); }
    setPicked([...chosen.filter((item) => !keys.includes(targetKey(item))), ...(on ? targets : [])]);
  };
  const toggle = (target: Target) => pick([target], !has(target));
  // TV가 여러 대면 한 번에 모두 고를 수 있다.
  const every = open.filter((item) => item.kind === "screen" && !lost.includes(item.id));
  const allPicked = every.every(has);
  // 공지사항은 휴대폰에 늘 함께 올라간다: 아직 안 올라갔으면 그것도 한 곳으로 센다.
  const phonesToo = phoneFixed && Boolean(phoneNote) && !shown.has("phones") && !has({ kind: "phones" });
  const count = chosen.length + (phonesToo ? 1 : 0);
  const at = "id" in stage ? tvs.list.find((screen) => screen.id === stage.id) : undefined;
  // 행사 대형 화면을 따라가게 해 둔 TV는 그 화면과 함께 바뀐다.
  const following = live.filter((screen) => screen.content.kind === "follow").length;
  const nowOf = (screen: ConsoleScreen) => `지금 ${contentWords(screen.content, workspace)}`;

  if (stage.at === "connect" || (stage.at === "swap" && at)) {
    return (
      <ConnectTv key={at?.id ?? "new"} eventId={eventId} tvs={tvs} replace={at} onClose={onClose} onBack={() => { if (startAt && at?.id === startAt && onBack) onBack(); else setStage({ at: "where" }); }}
        onDone={(id) => {
          // 이미 이 화면을 띄워 둔 TV를 바꿔 달았으면 고를 것이 없다: 보던 자리로 돌아간다.
          if (startAt === id && shown.has(`screen:${id}`) && onBack) { onBack(); return; }
          // 새로 연결한 TV에만 띄운다. 먼저 있던 TV는 손으로 고른 것만 함께 간다.
          opened(id);
          setPicked([...chosen.filter((item) => item.kind === "phones" || (byHand.current.has(targetKey(item)) && targetKey(item) !== `screen:${id}`)), { kind: "screen", id }]);
          byHand.current.add(`screen:${id}`);
          setStage({ at: "where" });
        }} />
    );
  }

  const back = () => setStage({ at: "where" });
  if (at && stage.at === "lost") {
    const cut = tvState(at) === "cut";
    const never = tvState(at) === "never";
    return (
      <StepDialog stepKey={`tv-lost-${at.id}`} question={cut ? `「${at.name}」의 연결을 끊어 두었습니다` : never ? `「${at.name}」은 아직 연결되지 않았습니다` : `「${at.name}」의 연결이 끊겼습니다`}
        sub={cut || never ? "그 자리에서 쓸 TV를 연결해 주세요." : "TV가 꺼졌거나 인터넷이 끊겼습니다. TV를 다시 켜면 저절로 이어집니다."} onBack={back} onClose={onClose}>
        {cut ? null : <StepChoice title="그래도 띄우기" note="다시 연결되면 바로 나옵니다" go flat onPress={() => { toggle({ kind: "screen", id: at.id }); setStage({ at: "where" }); }} />}
        <StepChoice title={cut || never ? "TV 연결하기" : "다른 TV로 바꾸기"} note="TV에 나온 번호를 넣습니다" go flat onPress={() => setStage({ at: "swap", id: at.id })} />
        <StepChoice title="지우기" note="이 TV를 목록에서 뺍니다" go flat onPress={() => setStage({ at: "remove", id: at.id })} />
      </StepDialog>
    );
  }
  if (stage.at === "list") {
    return (
      <StepDialog stepKey="tv-list" question="어느 TV를 고칠까요?" onBack={back} onClose={onClose}>
        {tvs.list.map((screen) => <StepChoice key={screen.id} title={screen.name} note={tvState(screen) === "on" ? nowOf(screen) : "연결되어 있지 않습니다"} go flat onPress={() => setStage({ at: "tv", id: screen.id })} />)}
      </StepDialog>
    );
  }
  if (at && (stage.at === "tv" || stage.at === "remove")) {
    return (
      <TvEdit key={at.id} eventId={eventId} tv={at} start={stage.at} tvs={tvs} onClose={onClose} onRemoved={back}
        onBack={stage.at === "tv" ? () => setStage({ at: "list" }) : back} onSwap={() => setStage({ at: "swap", id: at.id })} />
    );
  }

  if (ended && !phoneNote) {
    return <StepDialog stepKey="where" question="끝난 행사라 TV에 띄울 수 없습니다" sub={fresh ? `${quotedObject(title)} 저장했습니다.` : "TV에는 「행사가 종료되었습니다」가 나옵니다."} progress={progress} onBack={onBack} onClose={onClose} />;
  }
  const reading = tv && tvs.read === "loading" && !tvs.view;
  const all = allowed.length > 0 && !open.length;
  return (
    <StepDialog stepKey="where" question="어느 화면에 띄울까요?" sub={fresh ? `${quotedObject(title)} 저장했습니다.` : `「${title}」`} progress={progress} busy={busy} onBack={onBack} onClose={onClose}
      error={error || (tv && tvs.read === "error" && !tvs.view ? "TV 목록을 읽지 못했습니다. 잠시 뒤에 다시 열어 주세요." : "")}
      primary={{ label: count ? `${count}곳에 띄우기` : all ? "이미 모두 나오고 있습니다" : "화면을 골라 주세요", disabled: !count || reading, onPress: () => onLaunch(phonesToo ? [{ kind: "phones" }, ...chosen] : chosen) }}
      link={onLater ? { label: "나중에 띄우기", onPress: onLater } : undefined}>
      {phoneNote ? (
        <StepChoice title={PHONES_NAME} note={phoneNote} checked={phoneFixed || shown.has("phones") || has({ kind: "phones" })} disabled={busy || phoneFixed || shown.has("phones")}
          tag={shown.has("phones") ? "나오는 중" : undefined} data-choice="phones" onPress={() => toggle({ kind: "phones" })} />
      ) : null}
      {tv && mainOn ? (
        <StepChoice title={MAIN_NAME} note={`지금 ${mainNow}${following ? ` · 따라 나오는 TV ${following}대도 함께 바뀝니다` : ""}`} checked={shown.has("main") || has({ kind: "main" })} disabled={busy || shown.has("main")} tag={shown.has("main") ? "나오는 중" : undefined} data-choice="main" onPress={() => toggle({ kind: "main" })} />
      ) : null}
      {tv && every.length > 2 ? <button type="button" className={`${styles.quiet} ${styles.every}`} disabled={busy} onClick={() => pick(every, !allPicked)}>{allPicked ? "TV 모두 빼기" : `TV ${every.length}대 모두 고르기`}</button> : null}
      {tv ? tvs.list.map((screen) => {
        const state = tvState(screen);
        const key = `screen:${screen.id}`;
        const on = shown.has(key);
        const target: Target = { kind: "screen", id: screen.id };
        const soon = state !== "on" && fresher.includes(screen.id);
        return (
          <StepChoice key={screen.id} title={screen.name} note={soon ? "TV에서 여는 중입니다" : state === "on" ? nowOf(screen) : state === "lost" ? "TV가 꺼졌거나 인터넷이 끊겼습니다" : "아직 TV를 연결하지 않았습니다"} checked={on || has(target)} disabled={busy || on} data-choice={key}
            tag={state === "on" ? (on ? "나오는 중" : fresher.includes(screen.id) ? "방금 연결함" : undefined) : soon ? "연결하는 중" : "연결 끊김"} tagTone={state === "on" || soon ? "ok" : "bad"}
            onPress={() => { if (state === "on" || has(target)) toggle(target); else setStage({ at: "lost", id: screen.id }); }} />
        );
      }) : null}
      {ended && wanted ? <StepNote>끝난 행사라 TV에는 띄울 수 없습니다.</StepNote> : null}
      {tv && canEditTvs ? (
        <div className={styles.actions}>
          <StepAdd disabled={busy || reading} onPress={() => setStage({ at: "connect" })}>TV 연결</StepAdd>
          {tvs.list.length ? <button type="button" className={styles.quiet} disabled={busy} onClick={() => setStage({ at: "list" })}>TV 고치기</button> : null}
        </div>
      ) : null}
    </StepDialog>
  );
}
