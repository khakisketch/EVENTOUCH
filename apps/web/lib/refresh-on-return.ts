// Refresh a read-only screen when its reader comes back to it. The refresh only
// runs after a read proved the content can be loaded: a failed route refresh
// would replace what they are reading with an error or the offline page.
export const RETURN_REFRESH_GAP_MS = 10000;

type ReturnWindow = Pick<Window, "addEventListener" | "removeEventListener">;
type ReturnDocument = Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;

export function watchScreenReturn({ win, doc, canLoad, refresh, restored = false, now = Date.now }: {
  win: ReturnWindow;
  doc: ReturnDocument;
  canLoad: () => Promise<boolean>;
  refresh: () => void;
  // The router showed a copy it had kept, for example after Back inside the app.
  restored?: boolean;
  now?: () => number;
}): () => void {
  let loadedAt = now();
  // Set when an old copy of the page is on screen: its age is unknown, so the
  // gap does not apply until one refresh has run.
  let stale = restored;
  let busy = false;
  // A return that arrived during a check; it gets one more try if that check fails.
  let again = false;
  let stopped = false;

  async function check() {
    if (stopped || doc.visibilityState !== "visible") return;
    if (busy) { again = true; return; }
    if (!stale && now() - loadedAt < RETURN_REFRESH_GAP_MS) return;
    busy = true;
    again = false;
    let refreshed = false;
    try {
      if (await canLoad() && !stopped) {
        loadedAt = now();
        stale = false;
        refreshed = true;
        refresh();
      }
    } catch {
      // Keep the screen; the next return tries again.
    } finally {
      busy = false;
    }
    if (!refreshed && again) void check();
  }

  const onReturn = () => { void check(); };
  const onPageShow = (event: Event) => {
    if (!(event as PageTransitionEvent).persisted) return;
    stale = true;
    void check();
  };

  doc.addEventListener("visibilitychange", onReturn);
  win.addEventListener("pageshow", onPageShow);
  // A phone often unlocks before its network is back.
  win.addEventListener("online", onReturn);
  if (restored) void check();
  return () => {
    stopped = true;
    doc.removeEventListener("visibilitychange", onReturn);
    win.removeEventListener("pageshow", onPageShow);
    win.removeEventListener("online", onReturn);
  };
}
