import Link from "next/link";
import { BRAND } from "@/lib/brand";

const LINKS = [
  { href: "/chat", label: "Your contracts" },
  { href: "/insights", label: "Accuracy" },
  { href: "/privacy", label: "Privacy" },
];

function SiteFooter() {
  return (
    <footer className="overflow-hidden bg-band text-band-foreground">
      <div className="mx-auto max-w-6xl px-5 pt-16">
        <div className="flex flex-wrap justify-between gap-x-12 gap-y-6">
          <p className="max-w-sm text-band-muted">
            Not legal advice. The reviews are written by AI, so check important findings with a lawyer.
          </p>
          <ul className="flex flex-wrap gap-x-8 gap-y-2 font-medium">
            {LINKS.map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className="underline-offset-4 hover:underline">
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <a href="/api/v1/docs" className="underline-offset-4 hover:underline">
                API
              </a>
            </li>
          </ul>
        </div>
      </div>
      <p
        aria-hidden
        className="display mt-10 -mb-[0.18em] text-center text-[min(25vw,20rem)] leading-none tracking-[-0.05em] whitespace-nowrap text-primary select-none"
      >
        {BRAND}
      </p>
    </footer>
  );
}

export default SiteFooter;
