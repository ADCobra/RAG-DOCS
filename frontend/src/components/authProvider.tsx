"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { resetChats } from "@/store/slices/chatSlice";
import { AppDispatch, RootState } from "@/store/store";
import Loader from "./loader";

/** Shows its children to signed-in users and sends everyone else to the login page. */
function AuthProvider({ children }: React.PropsWithChildren) {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { user, loading } = useSelector((state: RootState) => state.user);

  useEffect(() => {
    if (loading || user) return;
    dispatch(resetChats());
    router.push("/login");
  }, [loading, user, router, dispatch]);

  return user && !loading ? (
    children
  ) : (
    <div className="h-dvh">
      <Loader />
    </div>
  );
}

export default AuthProvider;
