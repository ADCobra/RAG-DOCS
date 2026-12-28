import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SavedReview from "@/components/workspace/savedReview";
import { savedSample } from "@/lib/sample";

export const metadata: Metadata = { title: "Sample review" };

/** The saved review. It needs no server, login or AI, so it opens even when those are down. */
export default function Page() {
  if (!savedSample) redirect("/");
  return <SavedReview sample={savedSample} />;
}
