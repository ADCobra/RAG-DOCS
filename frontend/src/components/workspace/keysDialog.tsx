"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import CopyButton from "../copyButton";
import Loader from "../loader";
import TextField from "../site/textField";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

interface Key {
  _id: string;
  name: string;
  lastUsedAt?: string;
  expiresAt: string;
}

const day = (date: string) => new Date(date).toLocaleDateString("en-GB", { dateStyle: "medium" });

/** Keys that let Claude, or another app that speaks MCP, work with the user's contracts. */
function Keys() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    axios
      .get("/user/keys")
      .then(({ data }) => setKeys(data.keys))
      .catch((error) => toast.error(errorMessage(error)));
  }, []);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(errorMessage(error));
    }
    setBusy(false);
  };
  const create = (name: string) =>
    attempt(async () => {
      const { data } = await axios.post("/user/keys", { name });
      setKeys((now) => [data.key, ...(now ?? [])]);
      setSecret(data.secret);
    });
  const remove = (id: string) =>
    attempt(async () => {
      await axios.delete(`/user/keys/${id}`);
      setKeys((now) => now && now.filter((key) => key._id !== id));
      setSecret(null);
    });

  if (!keys) return <Loader label="Loading your keys" />;
  const command =
    secret &&
    `claude mcp add --transport http fineprint ${window.location.origin}/api/v1/mcp --header "Authorization: Bearer ${secret}"`;
  return (
    <div className="min-w-0 space-y-5">
      {command ? (
        <div className="space-y-3">
          <p>Run this in a terminal to add Fineprint to Claude Code. The key in it is shown only once.</p>
          <pre className="rounded-md bg-desk p-3 text-sm break-all whitespace-pre-wrap">{command}</pre>
          <CopyButton text={command} label="Copy command" />
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create(new FormData(e.currentTarget).get("name") as string);
          }}
        >
          <TextField label="Name of the key" name="name" maxLength={60} defaultValue="Claude" />
          <Button type="submit" disabled={busy}>
            Create a key
          </Button>
        </form>
      )}
      {keys.length > 0 && (
        <ul className="divide-y-2 border-t-2">
          {keys.map((key) => (
            <li key={key._id} className="flex items-center justify-between gap-3 pt-3 pb-3">
              <div className="min-w-0 text-sm">
                <p className="truncate font-semibold">{key.name}</p>
                <p className="text-muted-foreground">
                  {key.lastUsedAt ? `Last used ${day(key.lastUsedAt)}` : "Not used yet"}, works until {day(key.expiresAt)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                aria-label={`Remove ${key.name}`}
                onClick={() => remove(key._id)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function KeysDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect Claude</DialogTitle>
          <DialogDescription>
            With a key, Claude can list, read and search your contracts, review them and ask about them. It
            can&apos;t add or delete any. What it reads is sent to the company that runs that app.
          </DialogDescription>
        </DialogHeader>
        <Keys />
      </DialogContent>
    </Dialog>
  );
}

export default KeysDialog;
