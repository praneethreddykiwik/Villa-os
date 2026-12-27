import { redirect } from "next/navigation";
import { refusal } from "@/lib/auth/page-gate";
import { getSession, hasPermission } from "@/lib/auth/session";
import Overview from "./overview/page";

export const dynamic = "force-dynamic";

/**
 * The WhatsApp workspace landing screen. Managers get the overview, which shows
 * revenue; everyone else goes straight to the conversations they work in.
 */
export default async function WhatsAppHome(props: React.ComponentProps<typeof Overview>) {
  const refused = await refusal();
  if (refused) return refused;
  if (!hasPermission(await getSession(), "analytics.view")) redirect("/inbox/whatsapp/communication/whatsapp");
  return <Overview {...props} />;
}
