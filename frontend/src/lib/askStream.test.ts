import { afterEach, expect, it, vi } from "vitest";
import { askStream } from "./askStream";

const reply = (parts: string[], status = 200) =>
  vi.stubGlobal("fetch", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        parts.forEach((part) => controller.enqueue(encoder.encode(part)));
        controller.close();
      },
    });
    return new Response(body, { status });
  });

const collect = async () => {
  const events = [];
  for await (const event of askStream("c", "q")) events.push(event);
  return events;
};

afterEach(() => vi.unstubAllGlobals());

it("joins events that arrive split across network packets", async () => {
  reply(['{"type":"delta","te', 'xt":"Hi"}\n{"type":"sa', 'ved"}\n']);
  expect(await collect()).toEqual([
    { type: "delta", text: "Hi" },
    { type: "saved" },
  ]);
});

it("fails with the server's message, before or during the answer", async () => {
  reply(['{"message":"Too fast"}'], 429);
  await expect(collect()).rejects.toThrow("Too fast");
  reply(['{"type":"error","message":"Broke"}\n']);
  await expect(collect()).rejects.toThrow("Broke");
});

it("treats a cut-off answer as a failure", async () => {
  reply(['{"type":"delta","text":"Half"}\n']);
  await expect(collect()).rejects.toThrow("interrupted");
});
