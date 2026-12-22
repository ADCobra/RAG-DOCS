"use client";

import Link from "next/link";
import { useSelector } from "react-redux";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/brand";
import { RootState } from "@/store/store";

function SiteHeader() {
  const { user } = useSelector((state: RootState) => state.user);
  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5 text-sm">
        <Link href="/" className="text-lg font-bold tracking-tight">
          {BRAND}
        </Link>
        <Link
          href="/insights"
          className="ml-auto text-muted-foreground hover:text-foreground"
        >
          Accuracy
        </Link>
        {user ? (
          <Button asChild size="sm">
            <Link href="/chat">Open workspace</Link>
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline">
            <Link href="/login">Log in</Link>
          </Button>
        )}
      </div>
    </header>
  );
}

export default SiteHeader;
