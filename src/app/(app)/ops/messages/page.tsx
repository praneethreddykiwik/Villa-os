import { MessagesView } from "@/components/messaging/messages-view";
import { refusal } from "@/lib/auth/page-gate";

export const dynamic = "force-dynamic";

/**
 * Internal staff messaging. All state is client-side because the feature is
 * realtime-first — server rendering the thread would only be immediately
 * replaced by the live subscription.
 */
export default async function MessagesPage() {
  const refused = await refusal();
  if (refused) return refused;

  return <MessagesView />;
}
