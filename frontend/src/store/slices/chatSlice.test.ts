import { describe, expect, it } from "vitest";
import { chat, jobT } from "../types/chatTypes";
import reducer, { addJob, closeChat, openSaved, removeJob, updateJob } from "./chatSlice";

const job = (change: Partial<jobT> = {}): jobT => ({
  id: "j", chatId: "c", documentId: "d", side: "customer", language: "en", state: "running", done: 2, total: 5, found: 1, ...change,
});
const contract = { _id: "c", title: "T", documents: [] } as chat;
const opened = reducer(undefined, openSaved({ chat: contract, analyses: [], messages: [] }));

describe("background reviews", () => {
  it("only move forward", () => {
    let state = reducer(opened, addJob(job()));
    state = reducer(state, updateJob(job({ done: 4 })));
    state = reducer(state, updateJob(job({ done: 3 })));
    expect(state.jobs).toEqual([job({ done: 4 })]);
  });

  it("do not come back after they finished", () => {
    const state = reducer(reducer(opened, addJob(job())), removeJob("j"));
    expect(reducer(state, updateJob(job({ done: 5 }))).jobs).toEqual([]);
  });

  it("belong to the open contract", () => {
    expect(reducer(opened, addJob(job({ chatId: "other" }))).jobs).toEqual([]);
    expect(reducer(reducer(opened, addJob(job())), closeChat()).jobs).toEqual([]);
  });
});
