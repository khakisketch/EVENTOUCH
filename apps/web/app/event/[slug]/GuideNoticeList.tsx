import type { CSSProperties, ReactNode } from "react";
import { noticeHex, noticeInk } from "../../../lib/notice-color";
import RichText from "../../ui/RichText";
import GuideIcon from "./GuideIcon";
import styles from "./public-event.module.css";

export type GuideNotice = {
  id: string;
  title: string;
  body: string;
  pinned?: boolean;
  /** The notice's own card colors ("#rrggbb"); absent = the page's own look. */
  color?: string;
  textColor?: string;
  /** Console preview only: the notice being edited. */
  editing?: boolean;
  /** Console preview only: a note under the body (for example "게시 전 · 초안 미리보기"). */
  footer?: ReactNode;
};

// The notices card of the event guide. Pinned notices lead; the sort is stable,
// so each group keeps its own order. Shared by the public guide and the console
// preview; `editingClassName` is the preview's outline for the notice being edited.
export default function GuideNoticeList({
  notices,
  imageSrc,
  editingClassName,
  headingLevel = 3,
}: {
  notices: GuideNotice[];
  imageSrc: (fileId: string) => string;
  editingClassName?: string;
  /** The guide lists notices under a section heading (h3); a screen whose title is the h1 lists them as h2. */
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  // A notice with its own colors is a colored card; its title and text take the chosen ink (or one that reads).
  const colored = (notice: GuideNotice): CSSProperties | undefined => {
    const color = noticeHex(notice.color);
    const textColor = noticeHex(notice.textColor);
    if (!color && !textColor) return undefined;
    const ink = noticeInk(color, textColor);
    return { ...(color ? { background: color } : {}), ...(ink ? { color: ink } : {}) };
  };
  const ordered = [...notices].sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true));
  return (
    <div className={styles.card}>
      <ul className={styles.noticeList}>
        {ordered.map((notice) => (
          <li
            key={notice.id || "new"}
            data-pinned={notice.pinned || undefined}
            data-editing={notice.editing || undefined}
            data-colored={colored(notice) ? "" : undefined}
            style={colored(notice)}
            className={notice.editing ? editingClassName : undefined}
          >
            <span className={styles.noticeIcon} aria-hidden="true"><GuideIcon type="notice" /></span>
            <div className={styles.noticeBody}>
              <Heading>
                {notice.pinned ? <span className={styles.pin}>고정</span> : null}
                {notice.title}
              </Heading>
              {notice.body ? <RichText source={notice.body} imageSrc={imageSrc} /> : null}
              {notice.footer}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
