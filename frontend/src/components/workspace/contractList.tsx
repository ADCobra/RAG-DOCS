"use client";

import Link from "next/link";
import { useState } from "react";
import { Ellipsis, Plus } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import {
  changeChatNameHandler,
  closeChat,
  deleteAllChatHandler,
  deleteChatHandler,
  fetchChatByIdHandler,
} from "@/store/slices/chatSlice";
import { logoutHandler } from "@/store/slices/userSlice";
import { AppDispatch, RootState } from "@/store/store";
import { chat } from "@/store/types/chatTypes";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import Logo from "../site/logo";
import KeysDialog from "./keysDialog";
import TextField from "../site/textField";

type Confirmation = { title: string; text: string; action: string; run: () => void };

const PAGES = [
  { href: "/deadlines", label: "Deadlines" },
  { href: "/search", label: "Search all contracts" },
  { href: "/insights", label: "Accuracy" },
];

function ContractList({ onPick }: { onPick: () => void }) {
  const dispatch = useDispatch<AppDispatch>();
  const { chats, chat: current } = useSelector((s: RootState) => s.chat);
  const { user } = useSelector((s: RootState) => s.user);
  const [renaming, setRenaming] = useState<chat | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);

  const logout = () => dispatch(logoutHandler());

  return (
    <>
      <Link href="/" className="hidden h-14 shrink-0 items-center rounded-md px-3 md:flex">
        <Logo />
      </Link>
      <div className="p-3 md:px-0">
        <Button
          className="w-full"
          onClick={() => {
            dispatch(closeChat());
            onPick();
          }}
        >
          <Plus /> New contract
        </Button>
      </div>
      <nav aria-label="Contracts" className="flex-1 overflow-y-auto px-3 md:px-0">
        {chats.length === 0 && (
          <p className="px-3 text-sm text-muted-foreground">
            Contracts you add will be listed here.
          </p>
        )}
        <ul className="space-y-1">
          {chats.map((c) => (
            <li
              key={c._id}
              className={`flex items-center rounded-md pr-1 transition-colors ${c._id === current?._id ? "bg-desk font-semibold" : "hover:bg-muted"}`}
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate py-2.5 pl-3 text-left text-sm"
                onClick={() => {
                  if (c._id !== current?._id) dispatch(fetchChatByIdHandler({ chatId: c._id }));
                  onPick();
                }}
              >
                {c.title}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Options for ${c.title}`}>
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setRenaming(c)}>Rename</DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-high"
                    onSelect={() =>
                      setConfirming({
                        title: `Delete "${c.title}"?`,
                        text: "Its files, reviews and questions will be permanently deleted.",
                        action: "Delete contract",
                        run: () => dispatch(deleteChatHandler(c._id)),
                      })
                    }
                  >
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      </nav>
      <div className="border-t-2 p-3 md:px-0 md:pb-0">
        {PAGES.map(({ href, label }) => (
          <Link key={href} href={href} className="swipe block rounded-sm px-3 py-1.5 text-sm font-medium">
            {label}
          </Link>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="mt-2 w-full justify-between px-3">
              <span className="truncate">{user?.name}</span>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setConnecting(true)}>Connect Claude</DropdownMenuItem>
            {chats.length > 0 && (
              <DropdownMenuItem
                onSelect={() =>
                  setConfirming({
                    title: "Delete all contracts?",
                    text: "Every file, review and question in your account will be permanently deleted.",
                    action: "Delete all",
                    run: () => dispatch(deleteAllChatHandler()),
                  })
                }
              >
                Delete all contracts
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() =>
                user?.provider === "guest"
                  ? setConfirming({
                      title: "Log out and erase this guest account?",
                      text: "Guests can't log back in, so your contracts will be permanently deleted.",
                      action: "Log out and erase",
                      run: logout,
                    })
                  : logout()
              }
            >
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {user?.keptHours && (
          <p className="px-3 pt-1 text-xs text-muted-foreground">
            As a guest, you and your contracts are erased {user.keptHours} hours after your last visit.
          </p>
        )}
      </div>

      <KeysDialog open={connecting} onOpenChange={setConnecting} />

      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirming?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirming?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirming?.run}>{confirming?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!renaming} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Rename contract</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const newName = (new FormData(e.currentTarget).get("title") as string).trim();
              if (renaming && newName) dispatch(changeChatNameHandler({ chatId: renaming._id, newName }));
              setRenaming(null);
            }}
          >
            <TextField label="Name" name="title" maxLength={200} defaultValue={renaming?.title} />
            <Button type="submit">Rename</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default ContractList;
