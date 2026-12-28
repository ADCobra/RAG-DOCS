import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { analysisT, chat, commentT, feedbackT, jobT, messageT, practiceT, shareT } from "../types/chatTypes";
import axios from "../axios";
import handleError from "../handleError";

const createChatHandler = createAsyncThunk(
  "chat/createChatHandler",
  async (formdata: FormData) => {
    try {
      const { data } = await axios.post("/chat", formdata, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const createSampleHandler = createAsyncThunk(
  "chat/createSampleHandler",
  async () => {
    try {
      const { data } = await axios.post("/chat/sample");
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const fetchAllChatsHandler = createAsyncThunk(
  "chat/fetchAllChatsHandler",
  async () => {
    try {
      const { data } = await axios.get("/chat/");
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const fetchChatByIdHandler = createAsyncThunk(
  "chat/fetchChatByIdHandler",
  async ({ chatId }: { chatId: string; target?: Target }) => {
    try {
      const { data } = await axios.get(`/chat/${chatId}`);
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const deleteChatHandler = createAsyncThunk(
  "chat/deleteChatHandler",
  async (chatId: string) => {
    try {
      const { data } = await axios.delete(`/chat/${chatId}`);
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const changeChatNameHandler = createAsyncThunk(
  "chat/changeChatNameHandler",
  async ({ chatId, newName }: { chatId: string; newName: string }) => {
    try {
      const { data } = await axios.post(`/chat/change-name/${chatId}`, { newName });
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

const deleteAllChatHandler = createAsyncThunk(
  "chat/deleteAllChatHandler",
  async () => {
    try {
      const { data } = await axios.put(`/chat/delete-all`);
      return data;
    }
    catch (error: unknown) {
      return handleError(error);
    }
  }
)

/** A place in a document, and the quote to point at. */
export interface Target {
  documentId: string;
  page: number | null;
  quote?: string;
}

interface ChatState {
  chats: chat[];
  /** Creating or opening a contract, which replaces the whole workspace. */
  loading: boolean;
  error: string | null;
  message: string | null;
  chat: chat | null;
  chatMessages: messageT[];
  analyses: analysisT[];
  comments: commentT[];
  feedback: feedbackT[];
  share: shareT | null;
  /** Practice negotiations, newest first. */
  practices: practiceT[];
  /** Reviews that are still running. */
  jobs: jobT[];
  /** Where to open the contract, when it was reached from the deadlines or the search. */
  openAt: Target | null;
  /** Set when the sample was just opened, so its review starts by itself. */
  startReview: boolean;
}

const initialState: ChatState = {
  chats: [],
  loading: false,
  error: null,
  message: null,
  chat: null,
  chatMessages: [],
  analyses: [],
  comments: [],
  feedback: [],
  share: null,
  practices: [],
  jobs: [],
  openAt: null,
  startReview: false,
};

const failed = (state: ChatState, action: { error: { message?: string } }) => {
  state.loading = false;
  state.error = action.error.message || "Something went wrong";
};

const clear = (state: ChatState) => {
  state.chat = null;
  state.chatMessages = [];
  state.analyses = [];
  state.comments = [];
  state.feedback = [];
  state.share = null;
  state.practices = [];
  state.jobs = [];
  state.openAt = null;
};

const opened = (state: ChatState, action: { payload: { chat: chat } }) => {
  clear(state);
  state.loading = false;
  state.chat = action.payload.chat;
  state.chats.unshift(action.payload.chat);
};

const chatSlice = createSlice({
  name: "chat",
  initialState,
  reducers: {
    // Without this, the next person to sign in on this browser sees these chats.
    resetChats: () => initialState,
    clearChatNotices(state) {
      state.error = null;
      state.message = null;
    },
    closeChat: clear,
    /** Shows a contract that didn't come from the server. */
    openSaved(state, action: { payload: Pick<ChatState, "analyses"> & { chat: chat; messages: messageT[] } }) {
      clear(state);
      state.chat = action.payload.chat;
      state.analyses = action.payload.analyses;
      state.chatMessages = action.payload.messages;
    },
    reviewStarted(state) {
      state.startReview = false;
    },
    // Both arrive after a wait, by which time another contract may be open.
    addMessages(state, action: { payload: messageT[] }) {
      state.chatMessages.push(
        ...action.payload.filter((m) => m.chatId === state.chat?._id),
      );
    },
    addAnalysis(state, action: { payload: analysisT }) {
      const added = action.payload;
      if (added.chatId !== state.chat?._id) return;
      state.analyses = [
        added,
        ...state.analyses.filter((a) => a._id !== added._id),
      ];
    },
    addJob(state, action: { payload: jobT }) {
      const added = action.payload;
      if (added.chatId !== state.chat?._id) return;
      state.jobs = [added, ...state.jobs.filter((j) => j.id !== added.id)];
    },
    /** Updates can arrive late or out of order, and must not bring a finished job back. */
    updateJob(state, action: { payload: jobT }) {
      const next = action.payload;
      state.jobs = state.jobs.map((j) => (j.id === next.id && next.done >= j.done ? next : j));
    },
    removeJob(state, action: { payload: string }) {
      state.jobs = state.jobs.filter((j) => j.id !== action.payload);
    },
    updateChat(state, action: { payload: chat }) {
      const updated = action.payload;
      state.chats = state.chats.map((c) => (c._id === updated._id ? updated : c));
      if (state.chat?._id === updated._id) state.chat = updated;
    },
    addComment(state, action: { payload: commentT }) {
      if (action.payload.chatId === state.chat?._id) state.comments.push(action.payload);
    },
    removeComment(state, action: { payload: string }) {
      state.comments = state.comments.filter((c) => c._id !== action.payload);
    },
    addFeedback(state, action: { payload: feedbackT }) {
      const added = action.payload;
      if (added.chatId !== state.chat?._id) return;
      state.feedback = [added, ...state.feedback.filter((f) => f._id !== added._id)];
    },
    removeFeedback(state, action: { payload: string }) {
      state.feedback = state.feedback.filter((f) => f._id !== action.payload);
    },
    addPractice(state, action: { payload: practiceT }) {
      const added = action.payload;
      if (added.chatId !== state.chat?._id) return;
      const known = state.practices.some((p) => p._id === added._id);
      state.practices = known
        ? state.practices.map((p) => (p._id === added._id ? added : p))
        : [added, ...state.practices];
    },
    setShare(state, action: { payload: shareT | null }) {
      state.share = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(createChatHandler.pending, (state) => {
        state.loading = true;
      })
      .addCase(createChatHandler.fulfilled, opened)
      .addCase(createChatHandler.rejected, failed)

      .addCase(createSampleHandler.pending, (state) => {
        state.loading = true;
      })
      .addCase(createSampleHandler.fulfilled, (state, action) => {
        opened(state, action);
        state.startReview = true;
      })
      .addCase(createSampleHandler.rejected, failed)

      .addCase(fetchAllChatsHandler.fulfilled, (state, action) => {
        state.chats = action.payload.chats;
      })
      .addCase(fetchAllChatsHandler.rejected, failed)

      .addCase(fetchChatByIdHandler.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchChatByIdHandler.fulfilled, (state, action) => {
        state.loading = false;
        state.chat = action.payload.chat;
        state.chatMessages = action.payload.messages;
        state.analyses = action.payload.analyses;
        state.comments = action.payload.comments;
        state.feedback = action.payload.feedback;
        state.share = action.payload.share;
        state.practices = action.payload.practices;
        state.jobs = action.payload.jobs;
        state.openAt = action.meta.arg.target ?? null;
      })
      .addCase(fetchChatByIdHandler.rejected, failed)

      .addCase(deleteChatHandler.fulfilled, (state, action) => {
        state.message = "Contract deleted";
        state.chats = state.chats.filter(chat => chat._id !== action.meta.arg);
        if (state.chat?._id === action.meta.arg) clear(state);
      })
      .addCase(deleteChatHandler.rejected, failed)

      .addCase(changeChatNameHandler.fulfilled, (state, action) => {
        const updatedChat = action.payload.chat;
        const index = state.chats.findIndex(chat => chat._id === updatedChat._id);
        if (index !== -1) state.chats[index] = updatedChat;
        if (state.chat?._id === updatedChat._id) state.chat = updatedChat;
      })
      .addCase(changeChatNameHandler.rejected, failed)

      .addCase(deleteAllChatHandler.fulfilled, () => ({
        ...initialState,
        message: "All contracts deleted",
      }))
      .addCase(deleteAllChatHandler.rejected, failed);
  }
});

export const { resetChats, clearChatNotices, closeChat, openSaved, reviewStarted, addMessages, addAnalysis, addJob, updateJob, removeJob, updateChat, addComment, removeComment, addFeedback, removeFeedback, addPractice, setShare } = chatSlice.actions;
export { createChatHandler, createSampleHandler, fetchAllChatsHandler, fetchChatByIdHandler, deleteChatHandler, changeChatNameHandler, deleteAllChatHandler };
export default chatSlice.reducer;
