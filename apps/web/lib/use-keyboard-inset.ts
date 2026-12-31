"use client";

import { useEffect } from "react";

// 휴대폰 자판이 올라오면 화면 아래에 붙은 버튼이 자판 뒤로 숨는다(iOS Safari와 요즘 Android Chrome은 화면 높이를 줄이지 않는다).
// 자판이 가린 높이를 --ev-keyboard로 알려 주면 아래 버튼(BottomAction)이 그만큼 올라온다. 손가락으로 확대한 화면과 주소 줄이 접히는 정도는 자판이 아니다.
export function useKeyboardInset(): void {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const clear = () => { root.style.removeProperty("--ev-keyboard"); delete root.dataset.keyboard; };
    const update = () => {
      const hidden = view.scale > 1.01 ? 0 : Math.round(window.innerHeight - view.height - view.offsetTop);
      if (hidden < 120) { clear(); return; }
      root.style.setProperty("--ev-keyboard", `${hidden}px`);
      root.dataset.keyboard = "open";
    };
    update();
    view.addEventListener("resize", update);
    view.addEventListener("scroll", update);
    return () => { view.removeEventListener("resize", update); view.removeEventListener("scroll", update); clear(); };
  }, []);
}
