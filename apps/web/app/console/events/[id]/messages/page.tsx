import { redirect } from "next/navigation";
import { legacyMessageComposeHref } from "../../../console-handoff";
import { consolePageHref } from "../../../console-navigation";
import LegacyHashRedirect from "../../../LegacyHashRedirect";
import MessagingWorkspace from "./MessagingWorkspace";

// 문자(알림톡) 발송 (v1.2): the send list. The old template and auto-notice tabs of this screen moved to 안내 문자 관리 (`/messages/templates`),
// so their `#templates-heading` and `#auto-notify-heading` addresses move there.
export default async function ConsoleMessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const composeHref = legacyMessageComposeHref(id, await searchParams);
  if (composeHref) redirect(composeHref);
  const templates = consolePageHref("messageTemplates", id) ?? "";
  return (
    <section className="console-page messaging-page">
      <LegacyHashRedirect targets={{ "#templates-heading": templates, "#auto-notify-heading": `${templates}#auto-notify-heading` }} />
      <MessagingWorkspace eventId={id} />
    </section>
  );
}
