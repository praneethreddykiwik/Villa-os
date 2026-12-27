import { redirect } from "next/navigation";
import { refusal } from "@/lib/auth/page-gate";

/**
 * This page used to save text that no assistant ever read. The working editor
 * is the knowledge base under Settings, so old links and bookmarks go there.
 */
export default async function TrainingPage() {
  const refused = await refusal();
  if (refused) return refused;

  redirect("/settings/whatsapp");
}
