import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { analysisT, chat, messageT } from "../types/chatTypes";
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
  async (chatId: string) => {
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

interface ChatState {
  chats: chat[];
  /** Creating or opening a contract, which replaces the whole workspace. */
  loading: boolean;
  error: string | null;
  message: string | null;
  chat: chat | null;
  chatMessages: messageT[];
  analyses: analysisT[];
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
  startReview: false,
};

const failed = (state: ChatState, action: { error: { message?: string } }) => {
  state.loading = false;
  state.error = action.error.message || "Something went wrong";
};

const opened = (state: ChatState, action: { payload: { chat: chat } }) => {
  state.loading = false;
  state.chat = action.payload.chat;
  state.chatMessages = [];
  state.analyses = [];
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
    closeChat(state) {
      state.chat = null;
      state.chatMessages = [];
      state.analyses = [];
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
      })
      .addCase(fetchChatByIdHandler.rejected, failed)

      .addCase(deleteChatHandler.fulfilled, (state, action) => {
        state.message = "Contract deleted";
        state.chats = state.chats.filter(chat => chat._id !== action.meta.arg);
        if (state.chat?._id === action.meta.arg) {
          state.chat = null;
          state.chatMessages = [];
          state.analyses = [];
        }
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

export const { resetChats, clearChatNotices, closeChat, reviewStarted, addMessages, addAnalysis } = chatSlice.actions;
export { createChatHandler, createSampleHandler, fetchAllChatsHandler, fetchChatByIdHandler, deleteChatHandler, changeChatNameHandler, deleteAllChatHandler };
export default chatSlice.reducer;
