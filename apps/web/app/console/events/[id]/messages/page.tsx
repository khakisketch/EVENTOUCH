import { redirect } from "next/navigation";
import { legacyMessageComposeHref } from "../../../console-handoff";
import MessagingWorkspace from "./MessagingWorkspace";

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
  return (
    <section className="console-page messaging-page">
      <MessagingWorkspace eventId={id} />
    </section>
  );
}
