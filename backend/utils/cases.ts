import fs from "fs/promises";
import Rating, { type IRating } from "../models/ratingModel";

/** One entry of genai/eval/feedback_cases.json. */
export interface TestCase {
  id: string;
  kind: string;
  side: string;
  /** One clause, or the clauses that a finding read together. */
  clauses: string[];
  /** What the review said, and what it should say. */
  given: string;
  expected: string;
  note?: string;
  added: string;
}

/** Wrong findings that can be tested: shared by the user, with a risk level that a rule can check. */
export const waitingRatings = () =>
  Rating.find({
    correct: false,
    expected: { $ne: "explanation" },
    quotes: { $exists: true },
    decision: { $exists: false },
  }).sort({ createdAt: 1 });

export const toCase = (rating: IRating): TestCase => ({
  id: String(rating._id),
  kind: rating.kind,
  side: rating.side,
  clauses: rating.quotes!,
  given: rating.risk,
  expected: rating.expected!,
  ...(rating.note && { note: rating.note }),
  added: new Date().toISOString().slice(0, 10),
});

export const readCases = async (file: string): Promise<TestCase[]> => JSON.parse(await fs.readFile(file, "utf8"));

/** Saves the decision, and writes an accepted case to the file first so that it can't get lost. */
export const decide = async (rating: IRating, accepted: boolean, file: string) => {
  if (accepted) {
    const cases = (await readCases(file)).filter((c) => c.id !== String(rating._id));
    await fs.writeFile(file, `${JSON.stringify([...cases, toCase(rating)], null, 2)}\n`);
  }
  await Rating.updateOne({ _id: rating._id }, { decision: accepted ? "accepted" : "rejected" });
};
