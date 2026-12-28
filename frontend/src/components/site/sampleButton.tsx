"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createSampleHandler } from "@/store/slices/chatSlice";
import { guestLoginHandler } from "@/store/slices/userSlice";
import { AppDispatch, RootState } from "@/store/store";

const LABEL = "Try a sample contract";

/** Makes a live copy of the sample and opens it, with a guest account if needed. */
export const useLiveSample = () => {
  const [opening, setOpening] = useState(false);
  const { user, loading } = useSelector((state: RootState) => state.user);
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();

  const open = async () => {
    setOpening(true);
    try {
      if (!user) await dispatch(guestLoginHandler()).unwrap();
      await dispatch(createSampleHandler()).unwrap();
      router.push("/chat");
    } catch (error) {
      toast.error((error as Error).message || "The sample could not be opened");
      setOpening(false);
    }
  };
  return { open, opening, waiting: opening || loading };
};

function LiveSampleButton() {
  const { open, opening, waiting } = useLiveSample();
  return (
    <Button size="lg" onClick={open} disabled={waiting}>
      {opening ? "Opening the sample…" : LABEL}
    </Button>
  );
}

/** Opens the saved review when there is one, because that needs no server, login or AI. */
function SampleButton({ saved }: { saved: boolean }) {
  if (!saved) return <LiveSampleButton />;
  return (
    <Button asChild size="lg">
      <Link href="/sample">{LABEL}</Link>
    </Button>
  );
}

export default SampleButton;
