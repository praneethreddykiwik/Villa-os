import { redirect } from "next/navigation";

/**
 * This page used to save text that no assistant ever read. The working editor
 * is the knowledge base under Settings, so old links and bookmarks go there.
 */
export default function TrainingPage() {
  redirect("/settings/whatsapp");
}
