import { redirect } from "next/navigation";
import { consolePageHref } from "../../../../console-navigation";

// 옛 「보내기」 화면의 주소: 보낸 내역에서 「메시지 보내기」 팝업을 연다. 고른 사람·템플릿·가져올 메시지도 그대로 넘긴다.
export default async function ConsoleMessageComposePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const next = new URLSearchParams({ send: "1" });
  for (const key of ["copy", "edit", "template", "to"]) {
    const value = query[key];
    const first = Array.isArray(value) ? value[0] : value;
    if (first) next.set(key, first);
  }
  redirect(`${consolePageHref("messages", id)}?${next}`);
}
