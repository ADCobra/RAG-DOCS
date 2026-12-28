"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { showDate } from "@/lib/deadlines";
import type { SavedSample } from "@/lib/sample";
import { closeChat, openSaved } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import { documentT } from "@/store/types/chatTypes";
import Loader from "../loader";
import Logo from "../site/logo";
import { useLiveSample } from "../site/sampleButton";
import { Button } from "../ui/button";
import Frame from "./frame";
import Workspace from "./workspace";

const fileOf = (document: documentT) => `/sample/${document.name}`;

/** The sample contract with everything that the AI said about it, on the day it was saved. */
function SavedReview({ sample }: { sample: SavedSample }) {
  const dispatch = useDispatch<AppDispatch>();
  const chat = useSelector((s: RootState) => s.chat.chat);
  const { open, opening, waiting } = useLiveSample();

  useEffect(() => {
    dispatch(openSaved(sample));
    return () => {
      dispatch(closeChat());
    };
  }, [dispatch, sample]);

  return (
    <div className="flex h-dvh flex-col md:gap-3 md:p-3">
      <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 md:px-2 md:py-0">
        <Link href="/" className="rounded-sm">
          <Logo />
        </Link>
        <p className="order-last w-full text-sm text-muted-foreground md:order-none md:w-auto">
          A real review of a sample contract, written by {sample.model} on {showDate(sample.savedOn)}.
        </p>
        <Button size="sm" className="ml-auto" onClick={open} disabled={waiting}>
          {opening ? "Opening…" : "Open it live"}
        </Button>
      </header>
      <Frame>
        {chat?._id === sample.chat._id ? (
          <Workspace chat={chat} savedFile={fileOf} />
        ) : (
          <Loader label="Opening the review" />
        )}
      </Frame>
    </div>
  );
}

export default SavedReview;
