import { redirect } from "next/navigation";

// 예전 「스탭 인증형」 주소. 두 인증 방식은 「부스」 한 목록에 있다.
export default async function ConsoleBoothsStaffPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/events/${encodeURIComponent(id)}/booths`);
}
