"use client";

// 완주 경품(시안 15): 부스를 몇 곳 돌면 무엇을 줄지. 스위치는 물어보고 바로 바뀌고, 적는 칸은 「저장」 하나로 함께 저장한다.

import { useId, useState, type InputHTMLAttributes } from "react";
import ProductButton from "../../../../ui/ProductButton";
import ProductInput from "../../../../ui/ProductInput";
import ProductLink from "../../../../ui/ProductLink";
import { eulParticle } from "../../../../../lib/korean-particle.cjs";
import { useConsoleDraftGuard } from "../../../console-draft-guard";
import { consolePageHref } from "../../../console-navigation";
import Switch from "../../../console-ui/Switch";
import EventAsk from "../EventAsk";
import BoothFrame, { type BoothPageProps } from "./BoothFrame";
import { PRIZE_MAX, boothFactsOf, goalAnswers, goalCall, goalChange, type GoalAnswers } from "./booth-model";
import styles from "./booths.module.css";

export default function GoalHome({ eventId }: { eventId: string }) {
  return <BoothFrame eventId={eventId} pageId="boothsGoal" shape="form" failed="완주 경품을 불러오지 못했습니다." render={(props) => <GoalPage {...props} />} />;
}

function Box({ label, hint, unit, value, onValue, numeric, wide, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "size"> & {
  label: string; hint?: string; unit?: string; value: string; onValue: (value: string) => void; numeric?: boolean; wide?: boolean;
}) {
  const id = useId();
  return (
    <div className={styles.box} data-wide={wide || undefined}>
      <label htmlFor={id}>{label}</label>
      {hint ? <small id={`${id}-hint`}>{hint}</small> : null}
      <span className={styles.boxLine}>
        <ProductInput {...rest} id={id} value={value} autoComplete="off" inputMode={numeric ? "numeric" : undefined} aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onValue(numeric ? event.target.value.replace(/[^0-9]/g, "") : event.target.value)} />
        {unit ? <span aria-hidden="true">{unit}</span> : null}
      </span>
    </div>
  );
}

function GoalPage({ page, frame }: BoothPageProps) {
  const { eventId, facts, can, reload, tell } = page;
  // 고친 칸만 들고 있는다. 그사이 다른 사람이 바꾼 칸은 새 값으로 보인다.
  const [edits, setEdits] = useState<Partial<GoalAnswers>>({});
  const [at, setAt] = useState<"on" | "off" | "save" | null>(null);
  const [error, setError] = useState("");
  const canEdit = can("stamp.goal.save");
  const now: GoalAnswers = { ...goalAnswers(facts), ...edits };
  const change = goalChange(facts, now);
  const dirty = typeof change === "string" ? Object.keys(edits).length > 0 : change.goal !== null || change.initial !== null;
  useConsoleDraftGuard(facts.using && dirty);
  const edit = (patch: Partial<GoalAnswers>) => { setError(""); tell(""); setEdits({ ...edits, ...patch }); };
  const shared = { eventId, parse: boothFactsOf, seed: facts, onClose: () => setAt(null), onChanged: reload, onDone: tell };
  /** 처음 켤 때는 적을 것이 있어서 칸만 연다. 한 번 저장한 뒤로는 묻고 바로 켜고 끈다. */
  const turn = (on: boolean) => {
    setError(""); tell("");
    if (facts.goal) setAt(on ? "on" : "off"); else setEdits({ ...edits, on });
  };
  const goal = facts.goal;
  const given = (prize: string) => `「${prize}」${eulParticle(prize)} 줍니다.`;
  const few = (count: number) => (count > facts.booths.length ? [`지금 부스가 ${facts.booths.length}곳이라 아무도 완주할 수 없습니다. 부스를 더 만들거나 수를 낮춰 주세요.`] : []);
  const paid = (data: Record<string, unknown>) => (typeof data.minted === "number" && data.minted > 0 ? ` 이미 완주한 ${data.minted.toLocaleString("ko-KR")}명에게 경품이 생겼습니다.` : "");
  const visited = facts.booths.some((booth) => booth.used > 0);
  /** 켜거나 수를 낮추면 이미 다 돈 사람에게 바로 생긴다(server saveStampGoal). */
  const soon = (count: number) => (visited && count <= facts.booths.length ? [`이미 ${count}곳을 돈 참가자에게는 바로 경품이 생깁니다.`] : few(count));
  return (
    <>
      {frame({
        description: "부스를 몇 곳 돌면 어떤 경품을 줄지 정합니다.",
        children: (
          <form className={styles.goal} data-goal-form="" noValidate onSubmit={(event) => {
            event.preventDefault();
            if (!canEdit || !dirty) return;
            tell("");
            if (typeof change === "string") setError(change); else { setError(""); setAt("save"); }
          }}>
            <div className={styles.goalSwitch}>
              <div>
                <b id="goal-on">완주 경품 주기</b>
                <small id="goal-on-note">끄면 참가자 화면에도 나오지 않습니다.</small>
              </div>
              <span aria-hidden="true">{now.on ? (goal ? "켜짐" : "저장하면 켜집니다") : "꺼짐"}</span>
              <Switch label="완주 경품 주기" describedBy="goal-on-note" on={now.on} disabled={!canEdit} onChange={turn} />
            </div>
            {now.on ? (
              <div className={styles.goalPair}>
                <Box label="돌아야 하는 부스 수" unit="곳" numeric maxLength={3} value={now.count} disabled={!canEdit} onValue={(count) => edit({ count })} />
                <Box label="경품" wide maxLength={PRIZE_MAX} placeholder="예: 텀블러" value={now.prize} disabled={!canEdit} onValue={(prize) => edit({ prize })} />
              </div>
            ) : null}
            <Box label="처음에 주는 이용권" hint="참가자가 갖고 시작하는 장수" unit="장" numeric maxLength={3} value={now.initial} disabled={!canEdit} onValue={(initial) => edit({ initial })} />
            {error ? <p className={styles.goalError} role="alert">{error}</p> : null}
            <div className={styles.goalEnd}>
              {goal ? <ProductLink href={consolePageHref("rewards", eventId) ?? ""}>경품 지급 보기</ProductLink> : null}
              {canEdit ? <ProductButton type="submit" variant="primary" disabled={!dirty}>저장</ProductButton> : null}
            </div>
          </form>
        ),
      })}
      {at === "on" && goal ? (
        <EventAsk {...shared} yes="켜기" question="완주 경품을 다시 줄까요?" sub={`부스 ${goal.count}곳을 돌면 ${given(goal.prize)}`} notes={soon(goal.count)}
          done={(data) => `완주 경품을 켰습니다.${paid(data)}`} calls={(latest) => (!latest.goal || latest.goal.on ? [] : [goalCall(latest, { goal: { ...latest.goal, on: true }, initial: null })])} />
      ) : null}
      {at === "off" && goal ? (
        <EventAsk {...shared} yes="끄기" question="완주 경품을 그만 줄까요?" sub="참가자 화면에서도 사라집니다. 이미 생긴 경품은 그대로 남습니다." done="완주 경품을 껐습니다. 언제든 다시 켤 수 있습니다."
          calls={(latest) => (latest.goal?.on ? [goalCall(latest, { goal: { ...latest.goal, on: false }, initial: null })] : [])} />
      ) : null}
      {at === "save" && typeof change !== "string" ? (
        <EventAsk {...shared} yes="저장하기" question="이대로 저장할까요?"
          sub={[change.goal ? `부스 ${change.goal.count}곳을 돌면 ${given(change.goal.prize)}` : "", change.initial === null ? "" : change.initial ? `참가자는 이용권 ${change.initial}장을 갖고 시작합니다.` : "참가자는 이용권 없이 시작합니다."].filter(Boolean).join(" ")}
          notes={change.goal ? soon(change.goal.count) : []}
          calls={(latest) => { const wanted = goalChange(latest, now); return typeof wanted === "string" ? wanted : wanted.goal || wanted.initial !== null ? [goalCall(latest, wanted)] : []; }}
          done={(data) => { setEdits({}); return `저장했습니다.${paid(data)}`; }} />
      ) : null}
    </>
  );
}
