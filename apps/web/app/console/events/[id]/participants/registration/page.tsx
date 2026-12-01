import RegistrationWorkspace from "./RegistrationWorkspace";

// 참가자 › 신청 및 접수 (V3.3): 접수 열기·닫기와 접수 정책. 쓰기는 기존 명령(event.basics.save · form.publish ·
// form.close · contact.save)이고, 서버가 권한과 상태를 다시 확인한다.
export default async function ParticipantRegistrationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><RegistrationWorkspace eventId={id} /></section>;
}
