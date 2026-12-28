"use client";

import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import { setShare } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import CopyButton from "../copyButton";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Input } from "../ui/input";
import { View } from "./view";

function ShareDialog({ chatId, view }: { chatId: string; view: View }) {
  const share = useSelector((s: RootState) => s.chat.share);
  const keptHours = useSelector((s: RootState) => s.user.user?.keptHours);
  const dispatch = useDispatch<AppDispatch>();
  const [busy, setBusy] = useState(false);

  const send = async (request: () => Promise<{ data: { share?: typeof share } }>) => {
    setBusy(true);
    try {
      dispatch(setShare((await request()).data.share ?? null));
    } catch (error) {
      toast.error(errorMessage(error));
    }
    setBusy(false);
  };
  const create = () => send(() => axios.post(`/chat/${chatId}/share`, view));
  const remove = () => send(() => axios.delete(`/chat/${chatId}/share`));

  const current =
    share?.documentId === view.documentId && share.side === view.side && share.language === view.language;
  const link = share && `${window.location.origin}/shared/${share.token}`;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Share
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share this review</DialogTitle>
          <DialogDescription>
            Anyone with the link can read this document and its review, and add comments. They
            can&apos;t see your questions, rules or other contracts.
          </DialogDescription>
        </DialogHeader>
        {link && current ? (
          <div className="space-y-4">
            <Input readOnly value={link} aria-label="Private link" onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap gap-2">
              <CopyButton text={link} label="Copy link" />
              <Button variant="outline" size="sm" disabled={busy} onClick={remove}>
                Stop sharing
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              The link stops working on {new Date(share!.expiresAt).toLocaleDateString("en-GB", { dateStyle: "long" })}
              {keptHours
                ? `, or ${keptHours} hours after your last visit if that is sooner, because guest accounts are erased then.`
                : "."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {share && (
              <p className="text-sm">
                You are already sharing another view of this contract. A new link replaces that one.
              </p>
            )}
            <Button disabled={busy} onClick={create}>
              Create a link
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default ShareDialog;
