import ErrorHandler from "./errorHandler";

const TIMEOUT = 180_000;

// Calls the FastAPI service and returns its response once the status is known
// to be good. A 422 means the user's file is the problem, so its explanation
// is passed on; anything else stays in the server log.
export const openGenai = async (path: string, init: RequestInit, failure: string): Promise<Response> => {
  let response: Response;
  try {
    response = await fetch(`${process.env.FASTAPI_URL}/api/v1${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${process.env.FASTAPI_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (error) {
    console.error(`GenAI ${path} unreachable:`, error);
    throw new ErrorHandler(failure, 502);
  }
  if (response.ok) return response;

  const body: any = await response.json().catch(() => null);
  console.error(`GenAI ${path} returned ${response.status}`, body);
  if (response.status === 422 && typeof body?.detail === "string") throw new ErrorHandler(body.detail, 422);
  throw new ErrorHandler(failure, 502);
};

const callGenai = async (path: string, init: RequestInit, failure: string): Promise<any> => {
  const response = await openGenai(path, init, failure);
  return response.json().catch(() => {
    throw new ErrorHandler(failure, 502);
  });
};

/** The events of a streamed reply, which arrive as one JSON object per line. */
export async function* readEvents(response: Response): AsyncGenerator<any> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    rest += decoder.decode(part, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

export default callGenai;
