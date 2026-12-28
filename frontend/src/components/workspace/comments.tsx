"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { commentT } from "@/store/types/chatTypes";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

/** The comments on one clause, and a box to add another. */
function Comments({
  comments,
  about,
  onAdd,
  onDelete,
}: {
  comments: commentT[];
  /** The clause's title, for screen readers. */
  about: string;
  /** Resolves to whether the comment was saved. */
  onAdd: (text: string) => Promise<boolean>;
  onDelete?: (id: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!text?.trim()) return;
    setSaving(true);
    if (await onAdd(text)) setText(null);
    setSaving(false);
  };

  return (
    <div className="space-y-2 text-sm">
      {comments.length > 0 && (
        <ul aria-label={`Comments on ${about}`} className="space-y-2">
          {comments.map((c) => (
            <li key={c._id} className="flex items-start gap-2 rounded-md bg-muted px-3 py-2">
              <p className="min-w-0 flex-1 break-words whitespace-pre-wrap">
                <strong>{c.author}</strong>
                {c.byOwner && <span className="text-muted-foreground"> (owner)</span>}: {c.text}
              </p>
              {onDelete && (
                <button
                  type="button"
                  aria-label={`Delete ${c.author}'s comment`}
                  onClick={() => onDelete(c._id)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {text === null ? (
        <button
          type="button"
          onClick={() => setText("")}
          className="font-semibold text-link underline underline-offset-4"
        >
          {comments.length ? "Reply" : "Comment"}
          <span className="sr-only"> on {about}</span>
        </button>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Textarea
            autoFocus
            rows={3}
            maxLength={1000}
            value={text}
            aria-label={`Comment on ${about}`}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={saving || !text.trim()}>
              Post
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setText(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export default Comments;
