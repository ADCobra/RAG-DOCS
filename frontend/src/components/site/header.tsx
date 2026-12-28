"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { useSelector } from "react-redux";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RootState } from "@/store/store";
import Logo from "./logo";

const ACCURACY = { href: "/insights", label: "Accuracy" };
const VISITOR = [ACCURACY, { href: "/privacy", label: "Privacy" }];
const MEMBER = [{ href: "/deadlines", label: "Deadlines" }, { href: "/search", label: "Search" }, ACCURACY];

/** A bar that floats above the page and stays in view. */
function SiteHeader() {
  const { user } = useSelector((state: RootState) => state.user);
  const path = usePathname();
  const links = user ? MEMBER : VISITOR;
  return (
    <header className="sticky top-3 z-40 px-3 sm:top-4 sm:px-5">
      <div className="mx-auto flex h-15 max-w-6xl items-center gap-2 rounded-lg border-2 bg-background pr-2 pl-4">
        <Link href="/" className="mr-auto rounded-sm">
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 text-sm font-medium sm:flex">
          {links.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? "page" : undefined}
              className="swipe rounded-sm px-3 py-1.5 aria-[current]:underline aria-[current]:decoration-2 aria-[current]:underline-offset-8"
            >
              {label}
            </Link>
          ))}
        </nav>
        <Button asChild variant={user ? "default" : "outline"}>
          {user ? <Link href="/chat">Contracts</Link> : <Link href="/login">Log in</Link>}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Menu" className="sm:hidden">
              <Menu />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={14}>
            {links.map(({ href, label }) => (
              <DropdownMenuItem key={href} asChild className="px-3 py-2.5 text-base">
                <Link href={href}>{label}</Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export default SiteHeader;
