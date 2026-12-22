import { messageT, stepT } from "@/store/types/chatTypes";

export type AskEvent =
  | ({ type: "step" } & stepT)
  | { type: "delta"; text: string }
  | { type: "replace"; text: string }
  | { type: "saved"; userMessage: messageT; aiMessage: messageT }
  | { type: "error"; message: string };

const FAILURE = "The answer was interrupted. Please try again.";

/** Asks a question and yields the server's events, one per line, as they arrive. */
export async function* askStream(
  chatId: string,
  question: string,
): AsyncGenerator<AskEvent> {
  const response = await fetch("/api/v1/message/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, question }),
  });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? FAILURE);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as AskEvent;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "saved") finished = true;
      yield event;
    }
  }
  if (!finished) throw new Error(FAILURE);
}
