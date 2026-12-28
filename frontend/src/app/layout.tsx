import type { Metadata } from "next";
import { Newsreader, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import StoreProvider from "@/components/storeProvider";
import { Toaster } from "@/components/ui/sonner";
import { BRAND } from "@/lib/brand";

const grotesk = Schibsted_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
});
const serif = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: { default: `${BRAND}: contract review`, template: `%s | ${BRAND}` },
  description:
    "Finds risky clauses in a contract, compares versions, and links every finding to the exact page.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${grotesk.variable} ${serif.variable} font-sans antialiased`}
      >
        <StoreProvider>{children}</StoreProvider>
        <Toaster theme="light" />
      </body>
    </html>
  );
}
