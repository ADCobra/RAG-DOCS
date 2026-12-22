import Link from "next/link";
import SampleButton from "@/components/site/sampleButton";
import SiteHeader from "@/components/site/header";
import { Button } from "@/components/ui/button";
import WordDiff from "@/components/workspace/wordDiff";

const NOTES = [
  {
    clause: "2.2",
    before: "… the agreement renews automatically for further terms of 24 months each, unless the Customer gives written notice ",
    marked: "at least 180 days before the end of the current term.",
    risk: "High",
    tone: "border-high bg-high-soft text-high",
    mark: "high",
    note: "Miss a deadline six months out and you are committed for two more years.",
  },
  {
    clause: "3.3",
    before: "The Supplier may increase the fees at any time by giving 30 days' notice. ",
    marked: "There is no limit on the amount of an increase.",
    risk: "High",
    tone: "border-high bg-high-soft text-high",
    mark: "high",
    note: "Ask for one increase a year, with a cap.",
  },
  {
    clause: "6.2",
    before: "",
    marked: "These duties last for 5 years after the agreement ends.",
    risk: "Low",
    tone: "border-low bg-low-soft text-low",
    mark: "low",
    note: "Common, and it protects both sides equally.",
  },
];

const DIFF = [
  {
    text: "1.",
    words: [
      { op: "same", text: "Late payments carry interest at" },
      { op: "removed", text: "4" },
      { op: "added", text: "1" },
      { op: "same", text: "percent a month until paid." },
    ],
    effect: "Better for you",
    tone: "text-low",
  },
  {
    text: "2.",
    words: [
      {
        op: "added",
        text: "The Supplier may use Customer Data to train and improve its machine learning models, including models that it offers to other customers.",
      },
    ],
    effect: "Worse for you",
    tone: "text-high",
  },
] as const;

const STEPS = [
  ["Plan", "A question with several parts becomes several searches."],
  ["Search", "Each search looks through every document in the contract."],
  ["Write", "The answer appears as it is written, with a citation for each claim."],
  ["Check", "A second pass compares the answer with the sources. It corrects what they don't support, or says it found nothing."],
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="bg-desk">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 lg:grid-cols-[5fr_7fr] lg:items-center lg:py-20">
            <div>
              <h1 className="text-4xl leading-[1.08] font-bold tracking-tight text-balance sm:text-5xl">
                Know what you&apos;re signing.
              </h1>
              <p className="mt-5 max-w-md text-lg text-muted-foreground">
                Upload a contract to see which clauses could hurt you, what
                changed since the last draft, and the exact page that says so.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <SampleButton />
                <Button asChild size="lg" variant="outline">
                  <Link href="/chat">Upload your own</Link>
                </Button>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                The sample needs no account.
              </p>
            </div>

            <figure>
              <div className="bg-paper px-5 py-7 shadow-[0_1px_2px_rgb(23_33_43/0.15),0_12px_32px_rgb(23_33_43/0.1)] sm:px-9">
                <p className="mb-6 text-lg font-bold">
                  Cloud Services Agreement
                </p>
                <ol className="space-y-6">
                  {NOTES.map((n) => (
                    <li
                      key={n.clause}
                      className="grid gap-3 sm:grid-cols-[1fr_11rem] sm:gap-6"
                    >
                      <p className="font-contract leading-relaxed">
                        {n.clause} {n.before}
                        <mark className={n.mark}>{n.marked}</mark>
                      </p>
                      <p
                        className={`self-start border-l-2 px-3 py-2 text-sm ${n.tone}`}
                      >
                        <strong className="block">{n.risk} risk</strong>
                        <span className="text-foreground">{n.note}</span>
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
              <figcaption className="mt-3 text-sm text-muted-foreground">
                An illustration, using clauses from the sample contract.
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              See what the new draft slipped in
            </h2>
            <p className="mt-3 max-w-prose text-muted-foreground">
              Upload two versions and get every changed word. Ordinary code
              finds the differences, so the AI can&apos;t overlook one. It only
              explains whether each change helps you.
            </p>
            <div className="mt-6 divide-y border-y">
              {DIFF.map((d) => (
                <div key={d.text} className="py-4">
                  <WordDiff words={[...d.words]} />
                  <p className={`mt-1 text-sm font-semibold ${d.tone}`}>
                    {d.effect}
                  </p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              Ask, and check the answer yourself
            </h2>
            <p className="mt-3 max-w-prose text-muted-foreground">
              Every answer goes through four steps. Click a citation to open
              the page it came from.
            </p>
            <ol className="mt-6 divide-y border-y">
              {STEPS.map(([name, detail], i) => (
                <li key={name} className="grid grid-cols-[6rem_1fr] gap-4 py-4">
                  <span className="font-semibold">
                    {i + 1}. {name}
                  </span>
                  <span className="text-muted-foreground">{detail}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-5 py-6 text-sm text-muted-foreground">
          <p className="mr-auto">Not legal advice. Check important findings with a lawyer.</p>
          <Link href="/insights" className="hover:text-foreground">
            Accuracy
          </Link>
          <Link href="/privacy" className="hover:text-foreground">
            Privacy
          </Link>
        </div>
      </footer>
    </>
  );
}
