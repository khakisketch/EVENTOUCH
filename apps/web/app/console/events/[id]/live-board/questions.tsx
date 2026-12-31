"use client";

// 질문 하나 = 화면 하나. 만들 때와 고칠 때 같은 질문을 쓴다(만들 때는 「다음」, 고칠 때는 「바꾸기」).
// 보기를 누르면 그것이 답이고, 적는 칸은 버튼이나 Enter로 넘어간다. 무엇을 저장할지는 부르는 쪽(MakeSteps · EditSteps)이 정한다.

import { useState, type ReactNode } from "react";
import { randomCommandId } from "../../../../../lib/command-id";
import FindField from "../../../console-ui/FindField";
import StepDialog, { type StepAction, type StepQuit } from "../../../console-ui/StepDialog";
import { StepAdd, StepChoice, StepInput, StepList, StepNote, StepRow } from "../../../console-ui/StepParts";
import type { BoardSource, Pool } from "./live-board-model";
import { issueOf, keepQuiz, quizAnswer, type Draft, type Facts, type StepId } from "./make-model";

/** 한 번에 늘어놓을 이름 수. 더 많으면 찾아서 고른다. */
const SHOWN = 60;
const NTH = ["첫 번째", "두 번째", "세 번째", "네 번째", "다섯 번째", "여섯 번째", "일곱 번째", "여덟 번째", "아홉 번째", "열 번째"];
const nth = (index: number) => NTH[index] ?? `${index + 1}번째`;
const swap = <T,>(items: T[], at: number, next: T) => items.map((item, index) => (index === at ? next : item));
const without = <T,>(items: T[], at: number) => items.filter((_, index) => index !== at);

export type QuestionProps = {
  step: StepId; draft: Draft; onDraft: (draft: Draft) => void;
  /** 답했다. 보기를 누르면 그 답이 든 draft가 온다. */ onAnswer: (draft: Draft) => void;
  source: BoardSource; facts: Facts;
  /** 고치는 중(「바꾸기」)인지, 이미 시작한 룰렛처럼 이름·차례를 바꿀 수 없는지. */ editing?: boolean; started?: boolean;
  progress?: number; busy?: boolean; error?: string; onBack?: () => void; onClose: () => void; quit?: StepQuit | null;
  /** 퀴즈: 「이대로 끝내기」 */ onFinish?: () => void;
  /** 투표: 「한 사람이 여러 개 고르게 하기」를 쓸 수 있을 때 */ onMany?: (draft: Draft) => void;
  /** 질문 아래에 덧붙는 것(퀴즈 문제의 순서·지우기) */ extra?: ReactNode;
};

export default function Question({ step, draft, onDraft, onAnswer, source, facts, editing = false, started = false, progress, busy = false, error = "", onBack, onClose, quit, onFinish, onMany, extra }: QuestionProps) {
  const [issue, setIssue] = useState("");
  const [find, setFind] = useState("");
  const set = (patch: Partial<Draft>) => { setIssue(""); onDraft({ ...draft, ...patch }); };
  const cur = draft.cur;
  const setCur = (patch: Partial<Draft["cur"]>) => set({ cur: { ...cur, ...patch } });
  const answer = (next: Draft = draft) => {
    const why = issueOf(next, step, facts);
    setIssue(why);
    if (!why) onAnswer(next);
  };
  const next: StepAction = { label: editing ? "바꾸기" : "다음", onPress: () => answer() };
  const frame = (question: string, body: ReactNode, more: { sub?: ReactNode; primary?: StepAction | null; secondary?: StepAction; link?: StepAction } = {}) => (
    <StepDialog stepKey={`${step}:${draft.at}`} question={question} sub={more.sub} progress={progress} busy={busy} error={issue || error} onBack={onBack} onClose={onClose} quit={quit}
      primary={more.primary === null ? undefined : more.primary ?? next} secondary={more.secondary} link={more.link}>
      {body}
    </StepDialog>
  );
  /** 하나를 누르면 그것이 답인 질문. */
  const pick = <T extends string | boolean>(question: string, items: Array<{ value: T; title: string; note?: string }>, now: T | undefined, take: (value: T) => Draft, sub?: ReactNode) =>
    frame(question, items.map((item) => <StepChoice key={String(item.value)} title={item.title} note={item.note} selected={now === item.value} disabled={busy} data-choice={String(item.value)} onPress={() => { const value = take(item.value); onDraft(value); answer(value); }} />), { primary: null, sub });

  switch (step) {
    case "name":
      return frame(`${draft.kind === "draw" ? "추첨 이름을" : draft.kind === "quiz" ? "퀴즈 이름을" : draft.kind === "wheel" ? "룰렛 이름을" : "제목을"} 적어 주세요`,
        <StepInput label="이름" value={draft.name} maxLength={draft.kind === "draw" || draft.kind === "wheel" ? 80 : 100} placeholder={draft.kind === "draw" ? "예: 커피 쿠폰 추첨" : draft.kind === "wheel" ? "예: 점심 룰렛" : "이름"} onValue={(name) => set({ name })} />);
    case "pool": {
      const items: Array<{ value: Pool; title: string; note: string }> = [
        { value: "in", title: "입장한 사람", note: `지금 ${source.inside}명` },
        { value: "lucky", title: "럭키번호를 받은 사람", note: source.lucky.given ? `지금 ${source.lucky.given}명` : "참가자마다 번호를 하나씩 나눠 줍니다" },
        { value: "enter", title: "응모한 사람", note: "휴대폰에서 응모를 누른 사람" },
      ];
      return pick("누구 중에서 뽑을까요?", items, draft.pool, (pool) => ({ ...draft, pool }));
    }
    case "who":
      return pick("누구 중에서 뽑을까요?", [{ value: "in" as Pool, title: "입장한 사람" }, { value: "enter" as Pool, title: "응모한 사람", note: "휴대폰에서 응모를 누른 사람" }], draft.pool, (pool) => ({ ...draft, pool }));
    case "range":
      return frame("번호는 몇 번부터 몇 번까지인가요?", (
        <div data-step-range="">
          <StepRow unit="부터"><StepInput label="시작 번호" value={draft.range[0]} numeric maxLength={6} look="row" onValue={(value) => set({ range: [value, draft.range[1]] })} /></StepRow>
          <StepRow unit="까지"><StepInput label="끝 번호" value={draft.range[1]} numeric maxLength={6} look="row" onValue={(value) => set({ range: [draft.range[0], value] })} /></StepRow>
        </div>
      ), { sub: facts.missing ? `아직 번호가 없는 ${facts.missing}명에게도 이 안에서 나눠 줍니다.` : undefined });
    case "gifts":
      return frame("상품을 적어 주세요", (
        <>
          {draft.gifts.map((gift, index) => (
            <StepRow key={index} lead={gift.name || `${index + 1}등`} unit="명" drop={draft.gifts.length > 1 ? { label: `${gift.name || `${index + 1}등`} 지우기`, onPress: () => set({ gifts: without(draft.gifts, index) }) } : null}>
              <StepInput label={`${index + 1}등 상품 이름`} value={gift.prize} look="row" maxLength={70} placeholder="상품 이름" onValue={(prize) => set({ gifts: swap(draft.gifts, index, { ...gift, prize }) })} />
              <StepInput label={`${index + 1}등 인원`} value={gift.count} numeric look="count" maxLength={5} onValue={(count) => set({ gifts: swap(draft.gifts, index, { ...gift, count }) })} />
            </StepRow>
          ))}
          {draft.gifts.length < 20 ? <StepAdd onPress={() => set({ gifts: [...draft.gifts, { name: "", prize: "", count: "1" }] })}>등수 추가</StepAdd> : null}
        </>
      ), { sub: draft.gifts.length > 1 ? "낮은 등수부터 뽑습니다." : undefined });
    case "prizes":
      return frame("경품을 적어 주세요", (
        <>
          {draft.prizes.map((prize, index) => (
            <StepRow key={prize.id} unit="개" drop={!started && draft.prizes.length > 1 ? { label: `${prize.label || `${index + 1}번째 경품`} 지우기`, onPress: () => set({ prizes: without(draft.prizes, index) }) } : null}>
              <StepInput label={`${index + 1}번째 경품 이름`} value={prize.label} look="row" maxLength={80} placeholder="경품 이름" disabled={started} onValue={(label) => set({ prizes: swap(draft.prizes, index, { ...prize, label }) })} />
              <StepInput label={`${prize.label || `${index + 1}번째 경품`} 개수`} value={prize.count} numeric look="count" maxLength={6} placeholder={prize.endless ? "무제한" : "0"} onValue={(count) => set({ prizes: swap(draft.prizes, index, { ...prize, count, endless: prize.endless && !count }) })} />
            </StepRow>
          ))}
          <StepRow unit="꽝"><StepInput label="꽝일 때 나올 말" value={draft.miss} look="row" maxLength={80} placeholder="꽝일 때 나올 말" disabled={started} onValue={(miss) => set({ miss })} /></StepRow>
          {started || draft.prizes.length >= 19 ? null : <StepAdd onPress={() => set({ prizes: [...draft.prizes, { id: randomCommandId(), label: "", count: "", endless: false, weight: null, empty: false }] })}>경품 추가</StepAdd>}
          <StepNote>{draft.miss.trim() ? "참가자보다 경품이 적으면 그만큼 꽝이 나옵니다. 꽝을 비우면 모두 경품을 받습니다." : "꽝 없이 돌립니다. 경품이 다 나가면 룰렛이 끝납니다."}</StepNote>
        </>
      ));
    case "ask":
      return frame("무엇을 물어볼까요?", <StepInput label="질문" value={draft.ask} maxLength={draft.picks > 1 ? 80 : 100} placeholder="질문" onValue={(ask) => set({ ask })} />);
    case "opts": {
      const fixed = editing && draft.picks > 1;
      return frame("보기를 적어 주세요", (
        <>
          {draft.options.map((option, index) => (
            <StepRow key={option.id ?? index} lead={index + 1} drop={draft.options.length > 2 && !(fixed && option.id) ? { label: `${index + 1}번 보기 지우기`, onPress: () => set({ options: without(draft.options, index) }) } : null}>
              <StepInput label={`보기 ${index + 1}`} value={option.text} look="row" maxLength={80} placeholder={`보기 ${index + 1}`} onValue={(text) => set({ options: swap(draft.options, index, { ...option, text }) })} />
            </StepRow>
          ))}
          {draft.options.length < 20 ? <StepAdd onPress={() => set({ options: [...draft.options, { text: "" }] })}>보기 추가</StepAdd> : null}
        </>
      ), {
        sub: draft.ask || undefined,
        link: onMany ? (draft.picks > 1 ? { label: "한 사람이 하나만 고르게 하기", onPress: () => set({ picks: 1 }) } : { label: "한 사람이 여러 개 고르게 하기", onPress: () => { const why = issueOf(draft, step, facts); setIssue(why); if (!why) onMany({ ...draft, picks: 2 }); } }) : undefined,
      });
    }
    case "many": {
      const count = draft.options.filter((option) => option.text.trim()).length;
      return pick("몇 개까지 고르게 할까요?", Array.from({ length: Math.max(0, Math.min(20, count) - (editing ? 0 : 1)) }, (_, index) => { const value = index + (editing ? 1 : 2); return { value: String(value), title: value === count ? `모두(${value}개)` : `${value}개` }; }), String(draft.picks), (value) => ({ ...draft, picks: Number(value) }), draft.ask || undefined);
    }
    case "stars":
      return frame("별점으로 무엇을 물어볼까요?", (
        <>
          {draft.stars.map((star, index) => (
            <StepRow key={index} lead={index + 1} drop={draft.stars.length > 1 ? { label: `${index + 1}번 질문 지우기`, onPress: () => set({ stars: without(draft.stars, index) }) } : null}>
              <StepInput label={`질문 ${index + 1}`} value={star} look="row" maxLength={100} placeholder={`질문 ${index + 1}`} onValue={(value) => set({ stars: swap(draft.stars, index, value) })} />
            </StepRow>
          ))}
          {draft.stars.length < 20 ? <StepAdd onPress={() => set({ stars: [...draft.stars, ""] })}>질문 추가</StepAdd> : null}
        </>
      ));
    case "q1":
      return frame(`${editing && cur.id ? `${draft.at + 1}번` : nth(draft.at)} 문제를 적어 주세요`, <><StepInput label="문제" value={cur.text} maxLength={100} placeholder="문제" onValue={(text) => setCur({ text })} />{extra}</>, { primary: { ...next, label: "다음" } });
    case "q2":
      return frame("보기를 적어 주세요", (
        <>
          {cur.options.map((option, index) => (
            <StepRow key={index} lead={index + 1}><StepInput label={`보기 ${index + 1}`} value={option} look="row" maxLength={80} placeholder={`보기 ${index + 1}`} onValue={(text) => setCur({ options: swap(cur.options, index, text) })} /></StepRow>
          ))}
          {cur.options.length < 6 ? <StepAdd onPress={() => setCur({ options: [...cur.options, ""] })}>보기 추가</StepAdd> : null}
        </>
      ), { sub: cur.text, primary: { ...next, label: "다음" }, link: { label: "보기 없이 직접 쓰게 하기", onPress: () => { setIssue(""); onAnswer({ ...draft, cur: { ...cur, kind: "text" } }); } } });
    case "q3": {
      const options = cur.options.map((text, index) => ({ text: text.trim(), index })).filter((option) => option.text);
      return frame("정답을 눌러 주세요", options.map((option) => (
        <StepChoice key={option.index} title={option.text} selected={cur.right === option.index} disabled={busy} data-choice={String(option.index)} onPress={() => onAnswer(keepQuiz(draft, option.index))} />
      )), { sub: cur.text, primary: null });
    }
    case "q3s":
      return frame("정답을 적어 주세요", (
        <>
          {cur.words.map((word, index) => (
            <StepRow key={index} drop={index ? { label: `${index + 1}번째 정답 지우기`, onPress: () => setCur({ words: without(cur.words, index) }) } : null}>
              <StepInput label={index ? `${index + 1}번째 정답` : "정답"} value={word} maxLength={80} placeholder={index ? "이것도 정답" : "정답"} onValue={(text) => setCur({ words: swap(cur.words, index, text) })} />
            </StepRow>
          ))}
          {cur.words.length < 10 ? <StepAdd onPress={() => setCur({ words: [...cur.words, ""] })}>다르게 써도 정답으로 하기</StepAdd> : null}
        </>
      ), { sub: cur.text, primary: { label: editing ? "바꾸기" : "다음", onPress: () => { const why = issueOf(draft, step, facts); setIssue(why); if (!why) onAnswer(keepQuiz(draft)); } }, link: { label: "보기에서 고르게 하기", onPress: () => { setIssue(""); set({ cur: { ...cur, kind: "choice", options: cur.options.length > 1 ? cur.options : ["", "", "", ""] } }); onBack?.(); } } });
    case "qmore":
      return frame("문제를 더 넣을까요?", <StepList label="넣은 문제" items={draft.quizzes.map((quiz, index) => ({ key: String(index), lead: index + 1, title: quiz.text, note: `정답 ${quizAnswer(quiz)}` }))} />,
        { secondary: { label: "이대로 끝내기", onPress: () => onFinish?.() }, primary: draft.quizzes.length < 30 ? { label: "하나 더 넣기", onPress: () => onAnswer(draft) } : null });
    case "groups":
    case "firms": {
      const [all, unit, names, chosen] = step === "groups" ? ["모든 그룹", "그룹", source.groups, draft.groups] as const : ["모든 업체", "업체", source.companies, draft.firms] as const;
      const take = (next: string[]) => set(step === "groups" ? { groups: next } : { firms: next });
      // 이제 아무도 없는 그룹·업체라도 골라 둔 것이면 보인다(풀 수 있어야 하므로).
      const rows = [...names, ...chosen.filter((name) => !names.includes(name))];
      const words = find.trim().toLowerCase();
      const found = words ? rows.filter((name) => name.toLowerCase().includes(words)) : rows;
      return frame(`어느 ${unit}에서 뽑을까요?`, (
        <>
          {rows.length > 8 ? <FindField label={`${unit} 찾기`} placeholder={`${unit} 이름`} value={find} onValue={setFind} /> : null}
          {words ? null : <StepChoice title={all} checked={!chosen.length} disabled={busy} data-choice="all" onPress={() => take([])} />}
          {found.slice(0, SHOWN).map((name) => <StepChoice key={name} title={name} checked={chosen.includes(name)} disabled={busy} data-choice={name} onPress={() => take(chosen.includes(name) ? chosen.filter((item) => item !== name) : [...chosen, name])} />)}
          {found.length > SHOWN ? <StepNote>{`${found.length - SHOWN}개가 더 있습니다. 이름으로 찾아 주세요.`}</StepNote> : words && !found.length ? <StepNote>찾는 이름이 없습니다.</StepNote> : null}
        </>
      ), { sub: "여러 개를 고를 수 있습니다." });
    }
    case "company":
      return pick("업체별로 뽑을까요?", [{ value: false, title: "안 함", note: "모두 섞어서 뽑습니다" }, { value: true, title: "업체마다 뽑기", note: "같은 업체에서 한 곳만 당첨됩니다" }], draft.company, (company) => ({ ...draft, company }));
    case "repeat": {
      const items: Array<{ value: Draft["repeat"]; title: string; note: string }> = [
        { value: "EVENT", title: "안 됩니다", note: "한 번 당첨되면 다른 추첨에서도 빠집니다" },
        ...(draft.repeat === "PROGRAM" ? [{ value: "PROGRAM" as const, title: "다른 추첨에서는 됩니다", note: "이 추첨에서만 한 번 당첨됩니다" }] : []),
        { value: "NONE", title: "됩니다", note: "당첨된 사람도 다시 뽑힙니다" },
      ];
      return pick("한 사람이 두 번 당첨돼도 될까요?", items, draft.repeat, (repeat) => ({ ...draft, repeat }));
    }
    case "show": {
      const cell = draft.pool === "lucky" ? "한 칸씩" : "한 글자씩";
      const items: Array<{ value: Draft["show"]; title: string; note: string }> = [
        { value: "one", title: "한 명씩", note: "누를 때마다 한 명씩 나옵니다" }, { value: "all", title: "한꺼번에", note: "같은 등수가 모두 같이 나옵니다" },
        ...(draft.company ? [] : [{ value: "letters" as const, title: cell, note: draft.pool === "lucky" ? "번호를 한 칸씩 보여 줍니다" : "이름을 한 글자씩 보여 줍니다" }]),
      ];
      return pick("당첨자를 어떻게 보일까요?", items, draft.show, (show) => ({ ...draft, show }));
    }
    case "order":
      return pick("결과를 어떤 순서로 보일까요?", [{ value: false, title: "보기 순서", note: "적은 차례 그대로 보입니다" }, { value: true, title: "표가 많은 순서", note: "1위부터 보입니다" }], draft.ranking, (ranking) => ({ ...draft, ranking }));
    case "when":
      return pick("결과를 언제 보일까요?", [{ value: true, title: "마감한 뒤", note: "투표하는 동안에는 보이지 않습니다" }, { value: false, title: "투표하는 동안에도", note: "표가 늘어나는 것이 바로 보입니다" }], draft.afterClose, (afterClose) => ({ ...draft, afterClose }));
    case "time":
      return frame("룰렛을 언제 돌릴 수 있나요?", (
        <>
          <StepRow lead="시작"><StepInput label="시작 시간" type="datetime-local" look="row" value={draft.from} onValue={(from) => set({ from })} /></StepRow>
          <StepRow lead="끝"><StepInput label="끝나는 시간" type="datetime-local" look="row" value={draft.to} onValue={(to) => set({ to })} /></StepRow>
        </>
      ), { sub: "비워 두면 룰렛을 열어 둔 동안 언제나 돌릴 수 있습니다.", link: draft.from || draft.to ? { label: "시간을 정하지 않기", onPress: () => onAnswer({ ...draft, from: "", to: "" }) } : undefined });
    default:
      return null;
  }
}
