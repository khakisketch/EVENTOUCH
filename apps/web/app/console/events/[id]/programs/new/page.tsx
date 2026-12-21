import { redirect } from "next/navigation";

// 이벤트 만들기 (시안 13)는 `/programs?new=1`에 산다: 이 옛 주소는 거기로 보낸다(콘솔 메뉴가 알아보는 주소에서 열리게).
export default async function ConsoleNewEventRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/events/${encodeURIComponent(id)}/programs?new=1`);
}
