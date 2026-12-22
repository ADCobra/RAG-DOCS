"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createSampleHandler } from "@/store/slices/chatSlice";
import { guestLoginHandler } from "@/store/slices/userSlice";
import { AppDispatch, RootState } from "@/store/store";

/** Opens the sample contract in one click, making a guest account if needed. */
function SampleButton() {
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

  return (
    <Button size="lg" onClick={open} disabled={opening || loading}>
      {opening ? "Opening the sample…" : "Try a sample contract"}
    </Button>
  );
}

export default SampleButton;
