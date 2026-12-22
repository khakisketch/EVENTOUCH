"use client";

import B from "./home-blocks.module.css";

// 참가자 홈에 운영자가 직접 더한 글(homeMenus.blocks.custom). The rest of the home is the banner and the four tiles.

export function HomeCustomBlock({ title, body }: { title: string; body: string }) {
  return (
    <section className={B.block} aria-label={title} data-home-block="custom">
      <h2 className={B.blockTitle}>{title}</h2>
      {body ? <p className={B.body}>{body}</p> : null}
    </section>
  );
}
