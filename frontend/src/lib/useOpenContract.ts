import { useRouter } from "next/navigation";
import { useDispatch } from "react-redux";
import { fetchChatByIdHandler, Target } from "@/store/slices/chatSlice";
import { AppDispatch } from "@/store/store";

/** Opens a contract at a quote, from a page outside the workspace. */
export const useOpenContract = () => {
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  return (chatId: string, target: Target) => {
    dispatch(fetchChatByIdHandler({ chatId, target }));
    router.push("/chat");
  };
};
