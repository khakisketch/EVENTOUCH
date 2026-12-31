import { redirect } from "next/navigation";

// 예전 주소. 행사장 정보는 행사 설정의 팝업에서 고친다(owner 2026-12-28).
export default async function OldContentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/events/${encodeURIComponent(id)}/settings?open=venue`);
}
