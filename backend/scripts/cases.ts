// Goes through the wrong findings that people shared, one at a time, and adds
// the ones you accept to the tests in genai/eval/feedback_cases.json.
//
//   npm run cases
//
// It reads the database in MONGO_URL, from backend/.env or the environment.
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "path";
import { createInterface } from "readline/promises";
import { decide, waitingRatings } from "../utils/cases";

const FILE = path.resolve("../genai/eval/feedback_cases.json");
const SHOULD_BE: Record<string, string> = { none: "not a risk", low: "low", medium: "medium", high: "high" };

const main = async () => {
  dotenv.config({ quiet: true });
  if (!process.env.MONGO_URL) throw new Error("Set MONGO_URL in backend/.env first");
  await mongoose.connect(process.env.MONGO_URL);
  const waiting = await waitingRatings();
  console.log(waiting.length ? `${waiting.length} to look at.` : "Nothing new to look at.");

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let added = 0;
  for (const rating of waiting) {
    console.log(`\n${rating.kind} contract, reviewed for the ${rating.side}`);
    for (const quote of rating.quotes!) console.log(`  "${quote}"`);
    console.log(`The review said ${rating.risk} risk. The user says: ${SHOULD_BE[rating.expected!]}.`);
    if (rating.note) console.log(`Their note: ${rating.note}`);
    const answer = (await terminal.question("Add this to the tests? [y]es, [n]o, [l]ater, [q]uit: ")).trim().toLowerCase();
    if (answer.startsWith("q")) break;
    if (!answer.startsWith("y") && !answer.startsWith("n")) continue;
    await decide(rating, answer.startsWith("y"), FILE);
    if (answer.startsWith("y")) added++;
  }
  terminal.close();
  if (added) console.log(`\nAdded ${added}. Commit genai/eval/feedback_cases.json to keep ${added === 1 ? "it" : "them"}.`);
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
