import type { Metadata } from "next";

// The address is the key to the document, so it must not reach search engines
// or the sites that a visitor opens next.
export const metadata: Metadata = {
  title: "Shared review",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
