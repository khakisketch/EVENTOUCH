import { redirect } from "next/navigation";

// 예전 「참가 접수」 주소. 신청 받기와 받는 방식은 「양식 설정」 한 화면에 있다.
export default async function ParticipantRegistrationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/console/events/${encodeURIComponent(id)}/form`);
}
