"use client";

// 제목 줄 오른쪽: 아직 안 띄웠으면 「화면에 띄우기」, 나오고 있으면 어디에 나오는지와 「내리기」(owner 2026-12-28). 입장·퇴장과 참가자 사진이 함께 쓴다.

import ProductButton from "../../../../ui/ProductButton";
import { MonitorIcon } from "../../../console-ui/ConsoleIcons";
import type { AirLine } from "./to-screen-model";
import styles from "./to-screen.module.css";

export default function AirControl({ air, onShow, onLower }: { air: AirLine | null; onShow: () => void; onLower: () => void }) {
  if (!air) return <ProductButton type="button" variant="secondary" icon={<MonitorIcon />} aria-haspopup="dialog" data-screen-show="" onClick={onShow}>화면에 띄우기</ProductButton>;
  return (
    <>
      <p className={styles.pill} data-tone={air.tone} role="status">{air.text}</p>
      <ProductButton type="button" variant="secondary" aria-haspopup="dialog" data-screen-lower="" onClick={onLower}>내리기</ProductButton>
    </>
  );
}
