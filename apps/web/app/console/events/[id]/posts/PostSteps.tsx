"use client";

// 사진·게시글의 창: 기다리는 것을 하나씩 보며 승인하거나 숨기고, 공개한 것을 숨기고, 받기를 켜고 끄고, 참가자에게 보일 이름을 바꾼다.

import { useMemo, useState } from "react";
import { roParticle } from "../../../../../lib/korean-particle.cjs";
import { whenWords } from "../../../../../lib/when-words";
import StepDialog, { QUIT_EDITING } from "../../../console-ui/StepDialog";
import { StepInput, StepLine, StepNote } from "../../../console-ui/StepParts";
import { eventFileUrl } from "../event-files";
import { friendlyError } from "../live-board/live-board-model";
import { useRunCommand } from "../live-board/use-run-command";
import { useEventSteps } from "../use-event-steps";
import { KIND_WORDS, STATE_WORDS, TITLE_MAX, decideCall, doneWords, nextWaiting, phonePlace, postFactsOf, programOf, receiving, renameCalls, startCalls, stopCalls, type Post, type PostFacts, type PostKind, type PostState } from "./post-model";
import styles from "./posts.module.css";

export type PostAt = { do: "review" | "look" | "hide" | "reopen"; id: string } | { do: "start" | "stop" | "rename" };
type Shared = {
  eventId: string; kind: PostKind; /** 화면이 마지막으로 읽은 것. */ facts: PostFacts; canEdit: boolean;
  setAt: (at: PostAt | null) => void; onChanged: () => void; /** 끝난 일 한 줄. */ onDone: (text: string) => void;
};

export default function PostSteps({ at, ...shared }: Shared & { at: PostAt }) {
  const { facts, kind, setAt } = shared;
  if (!("id" in at)) return <Receiving {...shared} what={at.do} />;
  const { id } = at;
  const post = facts.posts[kind].find((item) => item.id === id);
  if (!post) return <StepDialog stepKey="gone" small question={`이미 없는 ${KIND_WORDS[kind].noun}입니다`} sub="다른 곳에서 지웠습니다." onClose={() => setAt(null)} primary={{ label: "확인", onPress: () => setAt(null) }} />;
  if (at.do === "review") return <Review {...shared} start={post} />;
  return <One {...shared} post={post} at={at.do} />;
}

/** 큰 사진과 설명, 또는 게시글 전체. who = 누가 언제 올렸는지도 적는다. */
function Body({ eventId, post, who = false }: { eventId: string; post: Post; who?: boolean }) {
  return (
    <figure className={styles.big} data-kind={post.kind}>
      {post.kind === "board" ? <blockquote>{post.words || "적은 내용이 없습니다."}</blockquote>
        : post.fileId
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={eventFileUrl(eventId, post.fileId)} alt={post.words || `${post.name}님이 올린 사진`} decoding="async" />
          : <span>사진을 불러올 수 없습니다</span>}
      {who || (post.kind === "photo" && post.words) ? (
        <figcaption>
          {post.kind === "photo" && post.words ? <b>{post.words}</b> : null}
          {who ? <small>{[`${post.name}님`, whenWords(post.at)].filter(Boolean).join(" · ")}</small> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** 기다리는 것을 하나씩: 답하면 다음 것이 바로 나온다. */
function Review({ eventId, kind, facts, setAt, onChanged, onDone, start }: Shared & { start: Post }) {
  const send = useRunCommand(eventId);
  const [now, setNow] = useState(start);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [count, setCount] = useState({ open: 0, hidden: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const { noun, unit } = KIND_WORDS[kind];
  const posts = facts.posts[kind];
  const left = posts.filter((post) => post.state === "wait" && !seen.has(post.id) && post.id !== now.id).length;

  const finish = (total: typeof count) => {
    const words = doneWords(kind, total);
    if (words) { onDone(words); onChanged(); }
    setAt(null);
  };
  const go = (done: ReadonlySet<string>, total: typeof count, message = "") => {
    const next = nextWaiting(posts, now.id, done);
    setSeen(done);
    setCount(total);
    setNote(message);
    if (next) setNow(next); else finish(total);
  };
  const decide = async (to: "open" | "hidden") => {
    if (busy) return;
    setBusy(true);
    setError("");
    const call = decideCall(now, to);
    const outcome = await send(call.command, call.payload);
    setBusy(false);
    if (outcome.ok) { go(new Set([...seen, now.id]), { ...count, [to]: count[to] + 1 }); return; }
    if (outcome.code !== "MODERATION_CHANGED") { setError(friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    // 그사이 다른 운영자가 정했다: 그 결정을 그대로 두고 다음으로 간다.
    onChanged();
    go(new Set([...seen, now.id]), count, `바로 앞의 ${noun}은 다른 운영자가 먼저 처리했습니다.`);
  };
  return (
    <StepDialog stepKey={`review-${now.id}`} wide={kind === "photo"} question={`이 ${noun}을 승인할까요?`} sub={`승인하면 ${phonePlace(facts, kind)}에 나옵니다.${left ? ` 뒤에 ${left}${unit} 더 있습니다.` : ""}`} busy={busy} error={error}
      onClose={() => finish(count)} secondary={{ label: "숨기기", onPress: () => void decide("hidden") }} primary={{ label: "승인", onPress: () => void decide("open") }}
      link={left ? { label: "나중에 정하기", onPress: () => go(new Set([...seen, now.id]), count) } : undefined}>
      {note ? <StepNote>{note}</StepNote> : null}
      <Body eventId={eventId} post={now} who />
    </StepDialog>
  );
}

const DECIDE: Record<"hide" | "reopen", { to: Exclude<PostState, "wait">; yes: string; keep: string }> = {
  hide: { to: "hidden", yes: "숨기기", keep: "그대로 두기" },
  reopen: { to: "open", yes: "다시 공개하기", keep: "취소" },
};

/** 크게 보기, 그리고 숨기기·다시 공개. */
function One({ eventId, kind, canEdit, setAt, onChanged, onDone, post, at }: Shared & { post: Post; at: "look" | "hide" | "reopen" }) {
  const send = useRunCommand(eventId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { noun } = KIND_WORDS[kind];
  const close = () => setAt(null);
  if (at === "look") {
    const turn = post.state === "open" ? "hide" : "reopen";
    return (
      <StepDialog stepKey="look" wide={kind === "photo"} question={`${post.name}님이 올린 ${noun}`} sub={[whenWords(post.at), STATE_WORDS[post.state]].filter(Boolean).join(" · ")} onClose={close} primary={{ label: "확인", onPress: close }}
        link={canEdit ? { label: DECIDE[turn].yes, onPress: () => setAt({ do: turn, id: post.id }) } : undefined}>
        <Body eventId={eventId} post={post} />
      </StepDialog>
    );
  }
  const { to, yes, keep } = DECIDE[at];
  const go = async () => {
    setBusy(true);
    setError("");
    const call = decideCall(post, to);
    const outcome = await send(call.command, call.payload);
    setBusy(false);
    onChanged();
    if (!outcome.ok) { setError(outcome.code === "MODERATION_CHANGED" ? "그사이 다른 운영자가 처리했습니다. 창을 닫고 지금 상태를 확인해 주세요." : friendlyError(outcome.status, outcome.code, outcome.message)); return; }
    onDone(to === "open" ? `${post.name}님의 ${noun}을 공개했습니다.` : `${post.name}님의 ${noun}을 숨겼습니다.`);
    close();
  };
  return (
    <StepDialog stepKey={at} wide={kind === "photo"} question={to === "open" ? `이 ${noun}을 다시 공개할까요?` : `이 ${noun}을 숨길까요?`} busy={busy} error={error} onClose={close}
      sub={to === "open" ? "참가자 휴대폰에 다시 나옵니다." : `${kind === "photo" ? "참가자 휴대폰과 TV" : "참가자 휴대폰"}에서 사라집니다. 언제든 다시 공개할 수 있습니다.`}
      secondary={{ label: keep, onPress: close }} primary={{ label: yes, onPress: () => void go() }}>
      <Body eventId={eventId} post={post} who />
    </StepDialog>
  );
}

/** 받기 켜기·끄기와 이름. 켤 때는 참가자에게 보일 이름을 먼저 보여 주고, 누르면 고칠 수 있다. */
function Receiving({ eventId, kind, facts: seed, setAt, onChanged, onDone, what }: Shared & { what: "start" | "stop" | "rename" }) {
  const { busy, error, setError, run } = useEventSteps(eventId, postFactsOf, onChanged, seed);
  const { noun, title: usual } = KIND_WORDS[kind];
  const old = useMemo(() => programOf(seed, kind)?.title ?? "", [seed, kind]);
  const [title, setTitle] = useState(old || usual);
  const [typed, setTyped] = useState(title);
  const [naming, setNaming] = useState(what === "rename");
  const close = () => setAt(null);
  const go = async (callsOf: Parameters<typeof run>[0], done: string) => { if (await run(callsOf)) { onDone(done); close(); } };
  if (what === "stop") {
    return (
      <StepDialog stepKey="stop" small question={`${noun}을 그만 받을까요?`} sub={`참가자가 새 ${noun}을 올릴 수 없습니다. 이미 공개한 ${noun}은 계속 보입니다.`} busy={busy} error={error} onClose={close}
        secondary={{ label: "계속 받기", onPress: close }} primary={{ label: "그만 받기", onPress: () => void go((latest) => stopCalls(latest, kind), `${noun}을 그만 받습니다. 언제든 다시 켤 수 있습니다.`) }} />
    );
  }
  if (naming) {
    const next = typed.trim();
    const renaming = what === "rename";
    const save = () => {
      if (!renaming) { setTitle(next); setNaming(false); return; }
      if (next === old) { close(); return; }
      void go((latest) => renameCalls(latest, kind, next), `이제 참가자 휴대폰에 「${next}」${roParticle(next)} 나옵니다.`);
    };
    return (
      <StepDialog stepKey="name" question="참가자에게 어떤 이름으로 보일까요?" sub="참가자 휴대폰의 「프로그램」에 이 이름이 나옵니다." busy={busy} error={error} quit={renaming && next !== old ? QUIT_EDITING : null} onClose={close}
        onBack={renaming ? undefined : () => { setTyped(title); setNaming(false); }} primary={{ label: "바꾸기", disabled: !next, onPress: save }}>
        <StepInput label="참가자에게 보일 이름" value={typed} maxLength={TITLE_MAX} placeholder={usual} onValue={(value) => { setError(""); setTyped(value); }} />
      </StepDialog>
    );
  }
  const early = seed.stage === "DRAFT";
  return (
    <StepDialog stepKey="start" question={`참가자 ${noun}을 받을까요?`} busy={busy} error={error} onClose={close}
      sub={`${early ? "행사를 공개하면 참가자 휴대폰의 「프로그램」에 나옵니다." : "참가자 휴대폰의 「프로그램」에 바로 나옵니다."} 올라온 ${noun}은 여기서 승인해야 공개됩니다.`}
      secondary={{ label: "취소", onPress: close }}
      primary={{ label: "받기", onPress: () => void go((latest) => startCalls(latest, kind, title), receiving(seed, kind) ? `이미 ${noun}을 받고 있습니다.` : `이제 참가자 ${noun}을 받습니다.`) }}>
      <StepLine label="참가자에게 보일 이름" value={title} disabled={busy} onPress={() => { setTyped(title); setNaming(true); }} />
    </StepDialog>
  );
}
