// 주소·번호를 클립보드에 넣는다. https가 아닌 주소에서는 클립보드 API가 없어 고른 글을 복사하는 방식으로 대신한다.
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return true; }
  } catch { /* 권한이 없으면 아래 방식으로 */ }
  // 열려 있는 팝업 밖의 칸은 고를 수 없으므로 지금 열린 팝업 안에 잠깐 둔다.
  const home = document.querySelector("dialog[open]") ?? document.body;
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  home.appendChild(area);
  const before = document.activeElement;
  area.select();
  let copied = false;
  try { copied = document.execCommand("copy"); } catch { copied = false; }
  area.remove();
  if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  return copied;
}
