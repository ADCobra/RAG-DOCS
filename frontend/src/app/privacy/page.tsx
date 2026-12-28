import type { Metadata } from "next";
import SiteFooter from "@/components/site/footer";
import SiteHeader from "@/components/site/header";

export const metadata: Metadata = { title: "Privacy" };

const SECTIONS: [string, string[]][] = [
  [
    "What is stored",
    [
      "Your name, email address and a hash of your password. If you sign in with Google, no password.",
      "The files you upload, along with their reviews, explanations, dates, comments, questions and answers. A scan or photo is stored as a readable PDF.",
      "Your own rules, if you write any.",
      "Your practice negotiations: what you and the AI said, and your score.",
      "How long each AI request took, what it cost and whether its answer passed the check. These figures are not linked to you or your files.",
      "Your answers to “Was this right?”. An anonymous count of them is kept after a contract is deleted. The clause itself and your reason are only kept if you tick the box that shares them.",
    ],
  ],
  [
    "Who else receives it",
    [
      "MongoDB stores your account, files and results. A PostgreSQL database stores the clauses and dates of your contracts, so that they can be searched and listed.",
      "While a review runs in the background, RabbitMQ and Redis pass it between the parts of this site. Redis holds the contract's text until the review is finished, or for at most 6 hours.",
      "Before contract text goes to Pinecone or an AI, simple rules replace names, phone numbers, email and home addresses, dates of birth, and identity, bank and card numbers with placeholders such as [PERSON_1]. The real details stay in this site's database and are put back into the answers. The rules can miss some, above all a name that the contract never introduces, such as with “Mr” or “son of”. Company names are not hidden.",
      "“Is this normal?” uses a small model of our own on this site's server. It sends nothing to anyone.",
      "Pinecone receives the text of your files, and your questions, to search them.",
      "Google Gemini receives contract text, your questions and what you say in a practice negotiation. Google's terms for the API key in use decide what it may do with them, and free keys can allow more than paid ones.",
      "If Gemini fails, the same text can go to OpenAI or to Anthropic instead, when whoever runs this site has set them up.",
      "If you create a key under “Connect Claude”, the app that you give it to can read your contracts until you remove the key or 90 days pass. Only a hash of the key is stored.",
    ],
  ],
  [
    "Who can open your files",
    [
      "Other users can't open your contracts unless you share a link. Anyone who has that link can read that document and its review and add comments, until you stop sharing or 30 days pass.",
      "Whoever runs this site could open them, because they have access to its database.",
    ],
  ],
  [
    "Deleting",
    [
      "Deleting a contract removes its files, search index, clauses, dates, reviews, practice negotiations, comments, share link and messages.",
      "Logging out of a guest account erases the account and everything in it. If you only close the browser, the same happens about a day after your last visit. The app shows guests the exact number of hours.",
      "A clause that you shared as a test can be taken back until you delete its contract. After that it can't be linked to you, so it can't be found again.",
    ],
  ],
  [
    "WhatsApp",
    [
      "If this site has a WhatsApp bot, Meta carries your messages, your files and the bot's answers, under WhatsApp's own terms.",
      "This site erases the file when its review starts, or an hour after you sent it if you don't ask for one. It stores a scrambled form of your phone number for a day, to count files and to recognise repeated messages.",
      "The voice note is made by Google Gemini from the text of the review.",
    ],
  ],
  [
    "Browser extension",
    [
      "The extension reads a page only when you press its button. The page's text goes to this site and to Google Gemini, or the AI that stands in for it, and is not stored.",
    ],
  ],
  ["Cookies", ["One cookie keeps you logged in. There are no tracking cookies."]],
];

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-2xl px-5 pt-14 pb-24 sm:pt-20">
        <h1 className="display text-6xl sm:text-7xl">Privacy</h1>
        <p className="mt-5 text-lg text-muted-foreground">
          This is a learning project. Please don&apos;t upload contracts that
          are confidential.
        </p>
        {SECTIONS.map(([title, points]) => (
          <section key={title} className="mt-10">
            <h2 className="font-serif text-2xl font-medium">{title}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-10">
          Questions:{" "}
          <a
            className="font-semibold text-link underline underline-offset-4"
            href="mailto:bondlicensedtokillqueen@gmail.com"
          >
            bondlicensedtokillqueen@gmail.com
          </a>
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
