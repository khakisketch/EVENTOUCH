import { redirect } from "next/navigation";
import MessagingWorkspace from "./MessagingWorkspace";

export default async function ConsoleMessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // Legacy participant handoff bookmarks still lead to the same recipient selection.
  if (query.to !== undefined) {
    const next = new URLSearchParams();
    for (const key of ["to", "status", "closeReturn"]) {
      const value = query[key];
      if (typeof value === "string") next.set(key, value);
      else if (Array.isArray(value) && value.length > 0) next.set(key, value[0]);
    }
    redirect(`/console/events/${encodeURIComponent(id)}/messages/compose?${next.toString()}`);
  }
  return (
    <section className="console-page messaging-page">
      <MessagingWorkspace eventId={id} />
    </section>
  );
}
