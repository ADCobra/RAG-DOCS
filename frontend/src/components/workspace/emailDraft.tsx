import { emailT } from "@/store/types/chatTypes";
import CopyButton from "../copyButton";
import Loader from "../loader";
import { Button } from "../ui/button";

function EmailDraft({
  email,
  running,
  busy,
  onWrite,
}: {
  email?: emailT;
  running: boolean;
  busy: boolean;
  onWrite?: () => void;
}) {
  if (running) return <Loader label="Writing the email" />;
  if (!email && !onWrite) return null;
  return (
    <section className="rounded-lg border-2 bg-paper p-4 sm:p-5">
      <h3 className="font-serif text-xl font-medium">Ask the other side for changes</h3>
      {email ? (
        <div className="mt-3 space-y-4">
          <div className="rounded-md bg-muted p-4">
            <p className="font-semibold">{email.subject}</p>
            <p className="mt-3 whitespace-pre-wrap">{email.body}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={`${email.subject}\n\n${email.body}`} label="Copy email" />
            <Button asChild variant="outline" size="sm">
              <a
                href={`mailto:?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`}
              >
                Open in mail app
              </a>
            </Button>
            {onWrite && (
              <Button variant="ghost" size="sm" onClick={onWrite} disabled={busy}>
                Write again
              </Button>
            )}
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 mb-4 text-muted-foreground">
            Get a short email that asks for the changes above. Nothing is sent for you.
          </p>
          <Button variant="outline" size="sm" onClick={onWrite} disabled={busy}>
            Draft an email
          </Button>
        </>
      )}
    </section>
  );
}

export default EmailDraft;
