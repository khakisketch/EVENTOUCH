import { redirect } from "next/navigation";

// 옛 「라이브 진행」 주소(owner 2026-12-22에 화면을 걷어 냈다): 라이브 이벤트 현황으로 보낸다.
// 만들기 화면이 넘기던 `?item=<항목 키>`는 그대로 넘겨 현황이 그 카드의 실행 팝업을 연다.
export default async function ConsoleLiveRunRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const item = typeof query.item === "string" && query.item ? `?item=${encodeURIComponent(query.item)}` : "";
  redirect(`/console/events/${encodeURIComponent(id)}/live-board${item}`);
}
