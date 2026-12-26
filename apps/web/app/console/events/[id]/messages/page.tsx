import { redirect } from "next/navigation";
import { legacyMessageComposeHref } from "../../../console-handoff";
import { consolePageHref } from "../../../console-navigation";
import LegacyHashRedirect from "../../../LegacyHashRedirect";
import MessagingWorkspace from "./MessagingWorkspace";

// 보낸 내역(2026-12-23). 템플릿과 자동 안내는 `/messages/templates` 한 화면이라, 옛 `#templates-heading`·`#auto-notify-heading` 주소는 그리로 보낸다.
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
