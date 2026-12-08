import { InviteMissing } from "./InviteFrame";

// notFound() from the invitation page (malformed token, unknown token, unreadable body) lands here, so the
// visitor sees what to do next while the response status stays 404.
export default function InviteNotFound() {
  return <InviteMissing />;
}
