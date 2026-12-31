import type { ReactNode } from "react";

/** 문의처 글: 전화번호·이메일은 붙임표에서 줄이 나뉘지 않고 통째로 다음 줄에 놓인다. */
export default function ContactText({ children }: { children: string }): ReactNode {
  return children.split(/([+\d][\d()-]*-[\d()-]*\d|\S+@\S+)/u).map((part, index) => (
    index % 2 ? <span key={index} style={{ display: "inline-block", maxWidth: "100%" }}>{part}</span> : part
  ));
}
