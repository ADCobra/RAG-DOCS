"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import Loader from "@/components/loader";
import { Input } from "@/components/ui/input";
import Comments from "@/components/workspace/comments";
import DocumentViewer from "@/components/workspace/documentViewer";
import Finding from "@/components/workspace/finding";
import Frame from "@/components/workspace/frame";
import Missing from "@/components/workspace/missing";
import Logo from "@/components/site/logo";
import { errorMessage } from "@/lib/errorMessage";
import { KINDS } from "@/lib/kinds";
import axios from "@/store/axios";
import { Target } from "@/store/slices/chatSlice";
import { commentT, documentT, reviewT, Side } from "@/store/types/chatTypes";

interface Shared {
  title: string;
  document: documentT;
  side: Side;
  expiresAt: string;
  review: Pick<reviewT, "kind" | "findings" | "missing">;
  comments: commentT[];
}

function SharedReview({ token, shared }: { token: string; shared: Shared }) {
  const { document, review, side, title } = shared;
  const [comments, setComments] = useState(shared.comments);
  const [name, setName] = useState("");
  const [target, setTarget] = useState<Target>({ documentId: document._id, page: 1 });
  // On small screens only one of the two is shown.
  const [showDocument, setShowDocument] = useState(false);
  const urlOf = useCallback(() => `/api/v1/shared/${token}/document`, [token]);

  const comment = async (quote: string, text: string) => {
    if (!name.trim()) {
      toast.error("Add your name first, at the top of the review");
      return false;
    }
    try {
      const { data } = await axios.post(`/shared/${token}/comments`, { name, quote, text });
      setComments((now) => [...now, data.comment]);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };

  return (
    <div className="flex h-dvh flex-col md:gap-3 md:p-3">
      <header className="flex h-14 shrink-0 items-center gap-4 px-4 text-sm md:h-10 md:px-2">
        <Link href="/" className="rounded-sm">
          <Logo />
        </Link>
        <button
          type="button"
          onClick={() => setShowDocument(!showDocument)}
          className="ml-auto font-semibold text-link underline underline-offset-4 lg:hidden"
        >
          {showDocument ? "Show the review" : "Show the document"}
        </button>
      </header>
      <Frame>
        <div className={`${showDocument ? "flex" : "hidden"} min-w-0 flex-1 lg:flex`}>
          <DocumentViewer
            urlOf={urlOf}
            documents={[document]}
            target={target}
            findings={review.findings}
            onTarget={setTarget}
          />
        </div>
        <section
          aria-label="Review"
          className={`${showDocument ? "hidden" : ""} relative min-w-0 flex-1 space-y-6 overflow-y-auto p-4 sm:p-6 lg:block lg:w-[27rem] lg:flex-none lg:border-l-2 xl:w-[32rem]`}
        >
          <div>
            <h1 className="display text-4xl break-words">{title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {KINDS[review.kind].label}, reviewed for the {KINDS[review.kind].sides[side].toLowerCase()}. Written
              with AI and not legal advice.
            </p>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold">Your name, for comments</span>
            <Input value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </label>
          <ul className="space-y-4">
            {review.findings.map((f, i) => (
              <Finding
                key={i}
                finding={f}
                onShow={(place) => {
                  setTarget({ documentId: document._id, ...place });
                  setShowDocument(true);
                }}
              >
                <div className="border-t-2 pt-3">
                  <Comments
                    about={f.title}
                    comments={comments.filter((c) => c.quote === f.quote)}
                    onAdd={(text) => comment(f.quote, text)}
                  />
                </div>
              </Finding>
            ))}
          </ul>
          <Missing missing={review.missing} />
        </section>
      </Frame>
    </div>
  );
}

export default function Page() {
  const { token } = useParams<{ token: string }>();
  const [shared, setShared] = useState<Shared | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    axios
      .get(`/shared/${token}`)
      .then(({ data }) => setShared(data))
      .catch((e) => setError(errorMessage(e)));
  }, [token]);

  if (shared) return <SharedReview token={token} shared={shared} />;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-5 text-center">
      {error ? (
        <>
          <h1 className="display text-4xl">{error}</h1>
          <p>Ask the person who sent it for a new one.</p>
        </>
      ) : (
        <Loader label="Opening the review" />
      )}
    </main>
  );
}
