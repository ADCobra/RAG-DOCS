"use client";

import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import AuthProvider from "@/components/authProvider";
import Loader from "@/components/loader";
import { Button } from "@/components/ui/button";
import ContractList from "@/components/workspace/contractList";
import Frame from "@/components/workspace/frame";
import UploadPanel from "@/components/workspace/uploadPanel";
import Workspace from "@/components/workspace/workspace";
import { clearChatNotices, fetchAllChatsHandler } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";

function Contracts() {
  const [listOpen, setListOpen] = useState(false);
  const dispatch = useDispatch<AppDispatch>();
  const { chat, loading, error, message } = useSelector((s: RootState) => s.chat);

  useEffect(() => {
    dispatch(fetchAllChatsHandler());
  }, [dispatch]);

  useEffect(() => {
    if (error) toast.error(error);
    if (message) toast.success(message);
    if (error || message) dispatch(clearChatNotices());
  }, [error, message, dispatch]);

  return (
    <div className="flex h-dvh flex-col md:flex-row md:gap-3 md:p-3">
      <div className="flex h-14 shrink-0 items-center gap-2 px-2 md:hidden">
        <Button
          variant="ghost"
          size="icon"
          aria-label={listOpen ? "Close contract list" : "Open contract list"}
          aria-expanded={listOpen}
          onClick={() => setListOpen(!listOpen)}
        >
          {listOpen ? <X /> : <Menu />}
        </Button>
        <span className="truncate font-serif text-lg font-medium">{chat?.title ?? "New contract"}</span>
      </div>
      <aside
        className={`${listOpen ? "flex" : "hidden"} min-h-0 flex-1 flex-col border-t-2 md:flex md:w-56 md:flex-none md:border-t-0`}
      >
        <ContractList onPick={() => setListOpen(false)} />
      </aside>
      <Frame className={listOpen ? "hidden md:flex" : undefined}>
        {loading ? (
          <Loader label="Preparing your contract" />
        ) : chat ? (
          <Workspace key={chat._id} chat={chat} />
        ) : (
          <UploadPanel />
        )}
      </Frame>
    </div>
  );
}

export default function Page() {
  return (
    <AuthProvider>
      <Contracts />
    </AuthProvider>
  );
}
