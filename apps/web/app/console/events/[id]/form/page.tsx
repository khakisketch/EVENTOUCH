import FormHome from "./FormHome";
import { configuredPublicBase } from "../../../../../lib/public-origin";

// 참가자 등록 › 양식 설정: 받을 항목과 신청 받기. 옛 /settings/fields와 /participants/registration 주소도 이 화면으로 온다.
export default async function EventFormPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <section className="console-page"><FormHome eventId={id} publicBase={configuredPublicBase()} /></section>;
}
