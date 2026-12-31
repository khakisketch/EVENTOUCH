import { consolePageHref } from "../../../console-navigation";
import LegacyHashRedirect from "../../../LegacyHashRedirect";
import MessagingWorkspace from "./MessagingWorkspace";

// 문자·알림톡(owner 2026-12-30): 보낸 내역과 「메시지 보내기」 팝업이 한 화면이다. 옛 `#templates-heading`·`#auto-notify-heading` 주소는 템플릿 설정으로 보낸다.
export default async function ConsoleMessagesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const templates = consolePageHref("messageTemplates", id) ?? "";
  return (
    <section className="console-page messaging-page">
      <LegacyHashRedirect targets={{ "#templates-heading": templates, "#auto-notify-heading": `${templates}#auto-notify-heading` }} />
      <MessagingWorkspace key={id} eventId={id} />
    </section>
  );
}
