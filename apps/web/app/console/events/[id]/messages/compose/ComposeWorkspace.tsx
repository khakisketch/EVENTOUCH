"use client";

import MessagingWorkspace from "../MessagingWorkspace";

// Message compose (W14): the writing screen lives on its own route.
// The workspace renders in dedicated compose mode here: all three sections
// together, the review in a ConsoleDialog modal, no step state. The list
// keeps its own composer until the 2-5 cutover; the shell carries the
// close-return intent the same way the list does.
export default function ComposeWorkspace({ eventId }: { eventId: string }) {
  return <MessagingWorkspace key={eventId} eventId={eventId} mode="compose" />;
}
