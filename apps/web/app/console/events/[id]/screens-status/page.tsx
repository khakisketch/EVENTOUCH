import { redirect } from "next/navigation";

// 예전 「대형 화면」 주소. 화면은 이제 만든 자리에서 띄우고 내린다(owner 2026-12-28): 이벤트는 이벤트 진행, 공지는 공지사항, 출입은 입장·퇴장.
export default async function OldScreensPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/events/${encodeURIComponent(id)}/live-board`);
}
