"use client";

import { useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import axios from "@/store/axios";
import Loader from "../loader";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../ui/dialog";
import { Textarea } from "../ui/textarea";

/** The user's own rules, one per line. They apply to every contract. */
function RulesDialog() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);

  const change = async (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setText(null);
    try {
      const { data } = await axios.get("/user/rules");
      setText(data.rules.join("\n"));
    } catch (error) {
      toast.error(errorMessage(error));
      setOpen(false);
    }
  };

  const save = async () => {
    const rules = text!.split("\n").map((rule) => rule.trim()).filter(Boolean);
    try {
      await axios.put("/user/rules", { rules });
      toast.success("Rules saved. They are used the next time you review a contract.");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          My rules
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>My rules</DialogTitle>
          <DialogDescription>
            Write one rule per line. Every contract you review is checked against them.
          </DialogDescription>
        </DialogHeader>
        {text === null ? (
          <Loader label="Loading your rules" />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <Textarea
              rows={7}
              value={text}
              aria-label="Rules, one per line"
              placeholder={"Flag any notice period over 30 days\nLate fees must be below 2% a month"}
              onChange={(e) => setText(e.target.value)}
            />
            <Button type="submit">Save rules</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default RulesDialog;
