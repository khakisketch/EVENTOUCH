"use client";

// 행사 사진(소유자 시안 1, 2026-12-29): 승인된 사진이 한 장씩 크게 나오고 아래에 올린 사람과 설명이 붙는다. 누르면 자르지 않은 사진 전체를 본다.
// 올리기는 제목 줄의 ⋯에 있다. 사진을 고르면 그 사진을 보여 주며 한 번 묻는다. 운영자가 승인하기 전의 사진은 본인에게도 그림 없이 상태만 알린다.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import ProductButton from "../../../ui/ProductButton";
import StepDialog from "../../../console/console-ui/StepDialog";
import { XIcon } from "../../../console/console-ui/ConsoleIcons";
import { StepInput } from "../../../console/console-ui/StepParts";
import { useMore } from "../../../console/events/[id]/use-more";
import AttendeeStateMessage from "../ui/AttendeeStateMessage";
import styles from "./photo-feed.module.css";

export type FeedPhoto = { id: string; name: string; caption: string; status: string; fileId: string; own: boolean };

const TYPES = "image/png,image/jpeg,image/webp";
/** 한 번에 그리는 사진 수. */
const PAGE = 20;

export default function PhotoFeed({ slug, moduleId, title, open, closed, canSend, photos, sending, unsettled, name, setName, caption, setCaption, error, clearError, onSend, pickRef }: {
  slug: string; moduleId: string; title: string;
  /** 지금 사진을 받는다. */ open: boolean; /** 받기가 끝났다. */ closed: boolean; /** 이 사람이 지금 올릴 수 있다. */ canSend: boolean;
  photos: FeedPhoto[]; sending: boolean; /** 보낸 사진의 결과를 아직 모른다. 화면 위의 「요청 결과 확인」에서 이어 간다. */ unsettled: boolean;
  /** 고른 사진의 이름. 보내고 나면 부모가 비운다. */ name: string; setName: (name: string) => void;
  caption: string; setCaption: (caption: string) => void; error: string; clearError: () => void; onSend: (file: File) => void;
  /** 제목 줄의 ⋯가 부르는 「사진 올리기」. */ pickRef: RefObject<(() => void) | null>;
}) {
  const field = useRef<HTMLInputElement>(null);
  /** 고른 사진. 창은 화면의 바깥 틀(main)에 붙인다: 행사 색은 이어받고, 프로그램 카드의 폼 모양은 섞이지 않는다. */
  const [picked, setPicked] = useState<{ file: File; url: string; host: Element } | null>(null);
  const [big, setBig] = useState<FeedPhoto | null>(null);
  const more = useMore(PAGE);
  const shown = photos.filter((photo) => photo.status === "APPROVED" && photo.fileId);
  const waiting = photos.filter((photo) => photo.own && photo.status === "PENDING").length;
  const refused = photos.filter((photo) => photo.own && photo.status !== "PENDING" && photo.status !== "APPROVED").length;
  const srcOf = (photo: FeedPhoto) => `/api/public/events/${encodeURIComponent(slug)}/files/${encodeURIComponent(photo.fileId)}`;
  const choose = useCallback(() => field.current?.click(), []);

  useEffect(() => { pickRef.current = choose; return () => { pickRef.current = null; }; }, [choose, pickRef]);
  // 고른 사진은 이 화면에만 있다: 화면을 떠나면 이름도 함께 비워 나가기 확인이 남지 않게 한다.
  const setNameRef = useRef(setName);
  setNameRef.current = setName;
  useEffect(() => () => setNameRef.current(""), []);
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);
  // 보냈거나(이름이 비었다) 결과를 모르게 됐으면 창을 닫는다.
  const over = picked !== null && !sending && (!name || unsettled);
  useEffect(() => { if (over) { setPicked(null); setNameRef.current(""); } }, [over]);

  const take = (file: File | undefined) => {
    if (!file) return;
    clearError();
    setPicked({ file, url: URL.createObjectURL(file), host: field.current?.closest("main") ?? document.body });
    setName(file.name);
  };
  const drop = () => { setPicked(null); setName(""); clearError(); };

  return (
    <div className={styles.page}>
      <input ref={field} id={`photo-file-${moduleId}`} type="file" accept={TYPES} hidden disabled={!canSend || sending}
        onChange={(event) => { take(event.target.files?.[0]); event.target.value = ""; }} />
      {waiting ? <AttendeeStateMessage kind="info" icon="clock" title={`내가 올린 사진 ${waiting}장을 운영자가 확인하고 있습니다`}>확인이 끝나면 이 화면에 나옵니다.</AttendeeStateMessage> : null}
      {refused ? <p className={styles.note}>내가 올린 사진 {refused}장은 공개되지 않았습니다.</p> : null}
      {closed && shown.length ? <p className={styles.note} role="status">지금은 사진을 받지 않습니다.</p> : null}
      {shown.length ? (
        <>
          <ul ref={more.list} className={styles.feed} aria-label={title}>
            {shown.slice(0, more.limit).map((photo) => (
              <li key={photo.id}>
                <button type="button" className={styles.frame} aria-haspopup="dialog" aria-label={`${photo.name}님의 사진 크게 보기`} onClick={() => setBig(photo)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={srcOf(photo)} alt={photo.caption || "참가자가 올린 사진"} loading="lazy" decoding="async" />
                </button>
                <p className={styles.who}><span>{photo.name}</span></p>
                {photo.caption ? <p className={styles.words}>{photo.caption}</p> : null}
              </li>
            ))}
          </ul>
          {shown.length > more.limit ? <ProductButton type="button" variant="secondary" className={styles.more} onClick={more.more}>{`사진 ${(shown.length - more.limit).toLocaleString("ko-KR")}장 더 보기`}</ProductButton> : null}
        </>
      ) : waiting ? null : (
        <AttendeeStateMessage kind="empty" icon="photo" title="아직 올라온 사진이 없습니다" action={canSend && !unsettled ? { label: "사진 올리기", onClick: choose } : undefined}>
          {open ? "첫 사진을 올려 보세요." : closed ? "지금은 사진을 받지 않습니다." : undefined}
        </AttendeeStateMessage>
      )}
      {picked && !over ? createPortal(
        <StepDialog stepKey="photo" question="이 사진을 올릴까요?" sub={`운영자가 확인하면 「${title}」에 나옵니다.`} busy={sending} error={error} onClose={drop}
          secondary={{ label: "다른 사진", onPress: choose }} primary={{ label: "올리기", onPress: () => onSend(picked.file) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picked.url} alt="고른 사진" className={styles.preview} decoding="async" />
          <StepInput label="사진 설명" value={caption} maxLength={300} placeholder="사진 설명을 적어 주세요" disabled={sending} onValue={setCaption} />
        </StepDialog>, picked.host) : null}
      {big ? <PhotoViewer photo={big} src={srcOf(big)} onClose={() => setBig(null)} /> : null}
    </div>
  );
}

/** 화면을 가득 채우는 사진 한 장. 어디를 누르든 닫히고, 휴대폰의 뒤로 가기와 Esc로도 닫힌다. */
function PhotoViewer({ photo, src, onClose }: { photo: FeedPhoto; src: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    if (box.current && !box.current.open) box.current.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={box} className={styles.viewer} aria-label={`${photo.name}님이 올린 사진`} onClose={onClose} onClick={() => box.current?.close()}>
      <button type="button" className={styles.close} aria-label="닫기"><XIcon /></button>
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={photo.caption || "참가자가 올린 사진"} decoding="async" />
        <figcaption><small>{photo.name}</small>{photo.caption ? <b>{photo.caption}</b> : null}</figcaption>
      </figure>
    </dialog>
  );
}
