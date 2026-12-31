// 참가자 공지사항: 공지 하나가 블록 하나이고 위에서 아래로 쌓인다(owner 2026-12-30 「인스타처럼 되어 있는데 이것을 블록으로」).
// 사진은 자르지 않고 다 보인다. 공지마다 고른 색은 사진이 있어도 블록에 칠한다. 콘솔의 색 고르기도 이 블록을 그대로 그려 보인다.

import type { CSSProperties } from "react";
import { NOTICE_GROUND, noticeHex, noticeInk } from "../../../../lib/notice-color";
import { withReaderName } from "../../../../lib/notice-name";
import { leadPicture } from "../../../../lib/rich-text";
import RichText from "../../../ui/RichText";
import { pinnedFirst, postedAgo, type HomeNotice } from "./home-notices";
import S from "./notice-blocks.module.css";

function ownColors(notice: HomeNotice): CSSProperties | undefined {
  const color = noticeHex(notice.color), textColor = noticeHex(notice.textColor);
  if (!color && !textColor) return undefined;
  return { ...(color ? { background: color } : {}), color: noticeInk(color || NOTICE_GROUND, textColor) };
}

export default function NoticeBlocks({ notices, readerName, imageSrc }: {
  notices: readonly HomeNotice[];
  /** 공지 속 [이름]에 들어갈 이름. 누구인지 모르면 빈 글자. */
  readerName: string;
  imageSrc: (fileId: string) => string;
}) {
  const named = (words: string) => withReaderName(words, readerName);
  return (
    <ul className={S.blocks} data-notice-blocks="">
      {pinnedFirst(notices).map((notice) => {
        const { picture, rest } = leadPicture(notice.body);
        const colors = ownColors(notice), when = postedAgo(notice.at);
        return (
          <li key={notice.id || notice.title} className={S.block} style={colors} data-pinned={notice.pinned || undefined} data-colored={colors ? "" : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {picture ? <img className={S.photo} src={imageSrc(picture.fileId)} alt={picture.alt} loading="lazy" decoding="async" /> : null}
            <div className={S.words}>
              {notice.pinned || when ? <p className={S.when}>{notice.pinned ? <b>고정</b> : null}{when ? <time dateTime={notice.at}>{when}</time> : null}</p> : null}
              <h2 className={S.title}>{named(notice.title)}</h2>
              {rest ? <RichText className={S.text} source={rest} imageSrc={imageSrc} words={named} /> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
