import { redirect } from "next/navigation";
import { refusal } from "@/lib/auth/page-gate";

/** "Villa profile" is now the general tab of Settings. */
export default async function VillaProfileRedirect() {
  const refused = await refusal();
  if (refused) return refused;

  redirect("/settings");
}
