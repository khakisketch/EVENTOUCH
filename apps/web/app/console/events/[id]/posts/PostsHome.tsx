"use client";

// 사진·게시글(시안 11): 참가자가 올린 것을 승인 대기·공개·숨김으로 나눠 보고 공개할 것을 고른다. 받기를 켜고 끄는 것과 TV에 띄우는 것도 여기서 한다.
// 사진(/programs/photo)과 게시글(/programs/board)은 한 화면의 두 쪽이고, 어느 쪽인지는 주소가 정한다.

import { useState } from "react";
import { usePathname } from "next/navigation";
import ProductButton from "../../../../ui/ProductButton";
import { canWriteEvent } from "../../../../../lib/event-capabilities";
import { whenWords } from "../../../../../lib/when-words";
import ConsoleEmptyState from "../../../console-ui/ConsoleEmptyState";
import { ImageIcon, MessageIcon } from "../../../console-ui/ConsoleIcons";
import ConsoleNotice from "../../../console-ui/ConsoleNotice";
import ConsolePage from "../../../console-ui/ConsolePage";
import ConsoleStatePanel from "../../../console-ui/ConsoleStatePanel";
import CountTabs from "../../../console-ui/CountTabs";
import RowMenu, { type RowMenuItem } from "../../../console-ui/RowMenu";
import { Seg } from "../../../console-ui/Seg";
import { NamedSwitch } from "../../../console-ui/Switch";
import { consolePageHref } from "../../../console-navigation";
import { eventFileUrl, saveFile, saveZip } from "../event-files";
import { useBoardData, type BoardData } from "../live-board/use-board-data";
import AirControl from "../to-screen/AirControl";
import { airLine } from "../to-screen/to-screen-model";
import { useTvs } from "../to-screen/use-tvs";
import PhotoScreenFlow, { photosOn, type PhotoScreenAt } from "./PhotoScreenFlow";
import PostSteps, { type PostAt } from "./PostSteps";
import { KIND_WORDS, STATE_WORDS, postFactsOf, programOf, receiving, type Post, type PostFacts, type PostKind, type PostState } from "./post-model";
import styles from "./posts.module.css";

const POLL_MS = 60000;
/** 한 번에 그리는 수. 사진이 수백 장이어도 화면이 무거워지지 않는다. */
const PAGE = 24;
const STATES: readonly PostState[] = ["wait", "open", "hidden"];

const inState = (posts: readonly Post[], state: PostState) => posts.filter((post) => post.state === state);
/** 기다리는 것이 있으면 그것부터 보인다. */
const firstState = (posts: readonly Post[]): PostState => (inState(posts, "wait").length ? "wait" : "open");

export default function PostsHome({ eventId }: { eventId: string }) {
  const { state, reload, stale } = useBoardData(eventId, "참가자가 올린 것을 불러오지 못했습니다.", POLL_MS);
  if (state.kind === "ready") return <Ready key={eventId} eventId={eventId} data={state} stale={stale} reload={reload} />;
  return (
    <ConsolePage pageId="programsPhoto" eventId={eventId}>
      {state.kind === "loading" ? <ConsoleStatePanel kind="loading" shape="cards" message="참가자가 올린 것을 불러오고 있습니다." /> : <ConsoleStatePanel kind="failed" message={state.message} reason={state.reason} onRetry={reload} />}
    </ConsolePage>
  );
}

function Ready({ eventId, data, stale, reload }: { eventId: string; data: Extract<BoardData, { kind: "ready" }>; stale: boolean; reload: () => void }) {
  const { model, event, workspace, source } = data;
  const kind: PostKind = usePathname()?.endsWith("/board") ? "board" : "photo";
  const facts: PostFacts = postFactsOf(event, workspace);
  const [show, setShow] = useState<PostState>(() => firstState(facts.posts[kind]));
  const [limit, setLimit] = useState(PAGE);
  const [at, setAt] = useState<PostAt | null>(null);
  const [screenAt, setScreenAt] = useState<PhotoScreenAt | null>(null);
  const [done, setDone] = useState("");
  const [problem, setProblem] = useState("");
  const [packing, setPacking] = useState(false);

  const archived = facts.stage === "ARCHIVED";
  const can = (command: string) => !archived && canWriteEvent({ role: model.role, userId: model.userId, memberships: model.memberships, eventId }, command);
  const canEdit = can("photo.moderate");
  const { noun, unit, receive } = KIND_WORDS[kind];
  const posts = facts.posts[kind];
  const list = inState(posts, show);
  const open = receiving(facts, kind);
  const photos = inState(facts.posts.photo, "open");

  const canScreen = kind === "photo" && facts.posts.photo.length > 0 && can("screen.content.set") && (facts.stage === "LIVE" || facts.stage === "READY");
  const tvs = useTvs(eventId, canScreen);
  const air = airLine(photosOn(source.display, tvs));

  const ask = (next: PostAt) => { setDone(""); setProblem(""); setAt(next); };
  const pick = (next: PostState) => { setShow(next); setLimit(PAGE); };
  const turn = (next: PostKind) => {
    // null을 넘겨야 Next가 주소가 바뀐 것을 안다(usePathname). 화면은 다시 만들지 않는다.
    window.history.replaceState(null, "", consolePageHref(next === "photo" ? "programsPhoto" : "programsBoard", eventId));
    pick(firstState(facts.posts[next]));
    setDone("");
    setProblem("");
  };
  const pack = async () => {
    if (packing) return;
    setPacking(true);
    setDone("");
    setProblem("");
    const error = await saveZip(`/api/events/${encodeURIComponent(eventId)}/attendee-photos.zip`);
    setPacking(false);
    if (error) setProblem(error); else setDone(`공개한 사진 ${photos.length}장을 내려받고 있습니다.`);
  };

  const rename = can("module.save") && programOf(facts, kind) !== null;
  const menu: RowMenuItem[] = [
    ...(rename ? [{ key: "rename", label: "이름 바꾸기", onSelect: () => ask({ do: "rename" }) }] : []),
    ...(kind === "photo" && photos.length ? [{ key: "zip", label: "공개한 사진 모두 내려받기", disabled: packing, onSelect: () => void pack() }] : []),
  ];
  const actions = (
    <>
      <NamedSwitch label={receive} on={open} disabled={!can("module.save")} onChange={(on) => ask({ do: on ? "start" : "stop" })} />
      {canScreen && tvs.view && (photos.length || air) ? <AirControl air={air} onShow={() => { setDone(""); setScreenAt("where"); }} onLower={() => { setDone(""); setScreenAt("lower"); }} /> : null}
      {menu.length > 1 ? <RowMenu name={KIND_WORDS[kind].tab} items={menu} />
        : menu.map((item) => <ProductButton key={item.key} type="button" variant="ghost" disabled={item.disabled} aria-haspopup={item.key === "rename" ? "dialog" : undefined} onClick={item.onSelect}>{item.label}</ProductButton>)}
    </>
  );

  /** 줄 오른쪽: 지금 할 일 하나와 나머지 ⋯. 사진은 눌러서 크게 볼 수 있다. */
  const look = (post: Post) => ask({ do: post.state === "wait" && canEdit ? "review" : "look", id: post.id });
  const tools = (post: Post) => {
    const button = (label: string, next: PostAt) => (
      <ProductButton type="button" variant="secondary" aria-haspopup="dialog" aria-label={`${post.name}님의 ${noun} ${label}`} onClick={() => ask(next)}>{label}</ProductButton>
    );
    const see: RowMenuItem = { key: "look", label: "크게 보기", onSelect: () => look(post) };
    const save: RowMenuItem = { key: "save", label: "내려받기", onSelect: () => saveFile(eventFileUrl(eventId, post.fileId), post.fileName) };
    const hide: PostAt = { do: "hide", id: post.id };
    const more: RowMenuItem[] = post.kind !== "photo" ? []
      : post.state === "wait" ? [see, { key: "hide", label: "숨기기", onSelect: () => ask(hide) }]
        : post.state === "open" && post.fileId ? [see, save] : [];
    if (!canEdit) return post.state === "open" && post.fileId ? <RowMenu name={`${post.name}님의 ${noun}`} items={more} /> : null;
    return (
      <>
        {post.state === "wait" ? button("승인", { do: "review", id: post.id }) : post.state === "open" ? button("숨기기", hide) : button("다시 공개", { do: "reopen", id: post.id })}
        {post.kind === "board" && post.state === "wait" ? button("숨기기", hide) : null}
        {more.length ? <RowMenu name={`${post.name}님의 ${noun}`} items={more} /> : null}
      </>
    );
  };
  const who = (post: Post) => <p className={styles.who}><b>{post.name}</b><small>{whenWords(post.at)}</small></p>;

  const empty = () => {
    const icon = kind === "photo" ? <ImageIcon /> : <MessageIcon />;
    if (posts.length) return <ConsoleEmptyState icon={icon} title={show === "wait" ? `승인을 기다리는 ${noun}이 없습니다` : show === "open" ? `아직 공개한 ${noun}이 없습니다` : `숨긴 ${noun}이 없습니다`} />;
    if (open) return <ConsoleEmptyState icon={icon} title={`아직 올라온 ${noun}이 없습니다`} description="참가자가 휴대폰의 「프로그램」에서 올리면 여기에 나옵니다." />;
    return <ConsoleEmptyState icon={icon} title={`참가자 ${noun}을 받지 않고 있습니다`} description={archived ? "이 행사에서는 받지 않았습니다." : can("module.save") ? `오른쪽 위의 「${receive}」를 켜면 참가자가 휴대폰에서 올릴 수 있습니다.` : `이벤트 권한이 있는 사람이 「${receive}」를 켜면 참가자가 올릴 수 있습니다.`} />;
  };

  return (
    <ConsolePage pageId="programsPhoto" eventId={eventId} eventName={model.eventName || undefined} headerActions={actions}>
      <div aria-live="polite" aria-atomic="true">
        {done ? <ConsoleNotice tone="success" role="status" action={{ label: "닫기", onClick: () => setDone("") }}>{done}</ConsoleNotice> : null}
        {problem ? <ConsoleNotice tone="danger" role="status" action={{ label: "닫기", onClick: () => setProblem("") }}>{problem}</ConsoleNotice> : null}
      </div>
      {stale ? <ConsoleNotice tone="warning" role="status" action={{ label: "다시 불러오기", onClick: reload }}>최신 내용을 불러오지 못했습니다. 아래는 마지막으로 읽은 내용입니다.</ConsoleNotice> : null}
      {archived ? <ConsoleNotice tone="info">보관한 행사라 볼 수만 있습니다.</ConsoleNotice>
        : !canEdit ? <ConsoleNotice tone="info">이 계정은 볼 수만 있습니다. 승인하거나 숨기려면 담당 운영자에게 권한을 요청하세요.</ConsoleNotice> : null}
      <div className={styles.page} data-posts={kind}>
        <div className={styles.bar}>
          <Seg label="무엇을 볼지" value={kind} onChange={turn} options={(["photo", "board"] as const).map((value) => ({ value, name: `${KIND_WORDS[value].tab} ${facts.posts[value].length.toLocaleString("ko-KR")}` }))} />
          {posts.length ? <CountTabs ariaLabel={`${noun} 상태`} value={show} onChange={(key) => pick(key as PostState)} items={STATES.map((state) => ({ key: state, label: STATE_WORDS[state], count: inState(posts, state).length }))} /> : null}
        </div>
        {!list.length ? empty() : kind === "photo" ? (
          <ul className={styles.grid} aria-label={`${STATE_WORDS[show]} 사진`}>
            {list.slice(0, limit).map((post) => (
              <li key={post.id} data-post={post.id}>
                <button type="button" className={styles.thumb} aria-haspopup="dialog" aria-label={`${post.name}님의 사진 크게 보기`} onClick={() => look(post)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {post.fileId ? <img src={eventFileUrl(eventId, post.fileId)} alt="" loading="lazy" decoding="async" /> : <ImageIcon />}
                </button>
                <div className={styles.under}>{who(post)}<div className={styles.tools}>{tools(post)}</div></div>
              </li>
            ))}
          </ul>
        ) : (
          <ul className={styles.rows} aria-label={`${STATE_WORDS[show]} 게시글`}>
            {list.slice(0, limit).map((post) => (
              <li key={post.id} data-post={post.id}>
                <div className={styles.text}>{who(post)}<p className={styles.words}>{post.words || "적은 내용이 없습니다."}</p></div>
                <div className={styles.tools}>{tools(post)}</div>
              </li>
            ))}
          </ul>
        )}
        {list.length > limit ? <ProductButton type="button" variant="secondary" className={styles.more} onClick={() => setLimit(limit + PAGE)}>{`${(list.length - limit).toLocaleString("ko-KR")}${unit} 더 보기`}</ProductButton> : null}
      </div>
      {at ? <PostSteps key={at.do === "review" ? "review" : "one"} eventId={eventId} kind={kind} facts={facts} canEdit={canEdit} at={at} setAt={setAt} onChanged={reload} onDone={setDone} /> : null}
      {screenAt && canScreen ? <PhotoScreenFlow eventId={eventId} board={data} reload={reload} tvs={tvs} at={screenAt} setAt={setScreenAt} /> : null}
    </ConsolePage>
  );
}
