import type { Metadata } from "next";
import SiteHeader from "@/components/site/header";

export const metadata: Metadata = { title: "Privacy" };

const SECTIONS: [string, string[]][] = [
  [
    "What is stored",
    [
      "Your name, email address and a hash of your password. If you sign in with Google, no password.",
      "The files you upload, along with their reviews, comparisons, questions and answers.",
      "How long each AI request took, what it cost and whether its answer passed the check. These figures are not linked to you or your files.",
    ],
  ],
  [
    "Who else receives it",
    [
      "MongoDB stores your account, files and results.",
      "Pinecone receives the text of your files, and your questions, to search them.",
      "Google Gemini receives contract text and your questions to write reviews and answers. Google's terms for the API key in use decide what it may do with them, and free keys can allow more than paid ones.",
    ],
  ],
  [
    "Who can open your files",
    [
      "Other users can't open your contracts. Whoever runs this site could, because they have access to its database.",
    ],
  ],
  [
    "Deleting",
    [
      "Deleting a contract removes its files, search index, reviews and messages.",
      "Logging out of a guest account erases the account and everything in it. A guest who only closes the browser leaves their data behind.",
    ],
  ],
  ["Cookies", ["One cookie keeps you logged in. There are no tracking cookies."]],
];

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-5 py-12">
        <h1 className="text-3xl font-bold tracking-tight">Privacy</h1>
        <p className="mt-3 text-muted-foreground">
          This is a learning project. Please don&apos;t upload contracts that
          are confidential.
        </p>
        {SECTIONS.map(([title, points]) => (
          <section key={title} className="mt-8">
            <h2 className="text-lg font-semibold">{title}</h2>
            <ul className="mt-2 list-disc space-y-2 pl-5">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-8">
          Questions:{" "}
          <a
            className="text-primary underline"
            href="mailto:bondlicensedtokillqueen@gmail.com"
          >
            bondlicensedtokillqueen@gmail.com
          </a>
        </p>
      </main>
    </>
  );
}
