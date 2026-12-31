import ConsoleHome from "./ConsoleHome";
import { configuredPublicBase } from "../../lib/public-origin";

// Workspace home: a compact, schedule-first event directory. Each event's
// overview owns the event-specific operating dashboard.
export default function ConsolePage() {
  return (
    <section className="console-page console-home-page" aria-label="행사 워크스페이스">
      <ConsoleHome publicBase={configuredPublicBase()} />
    </section>
  );
}
