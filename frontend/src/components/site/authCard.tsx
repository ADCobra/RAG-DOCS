"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import GoogleButton from "@/components/googleButton";
import Loader from "@/components/loader";
import SiteHeader from "@/components/site/header";
import { clearError } from "@/store/slices/userSlice";
import { AppDispatch, RootState } from "@/store/store";

/** The frame around the log in and sign up forms. */
function AuthCard({
  title,
  google,
  footer,
  children,
}: {
  title: string;
  google: string;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, loading, error } = useSelector((s: RootState) => s.user);
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();

  useEffect(() => {
    if (user) router.replace("/chat");
  }, [user, router]);

  useEffect(() => {
    if (!error) return;
    toast.error(error);
    dispatch(clearError());
  }, [error, dispatch]);

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex flex-1 items-start justify-center bg-desk px-5 py-12 sm:py-20">
        <div className="w-full max-w-sm bg-paper p-6 shadow-sm sm:p-8">
          <h1 className="mb-6 text-2xl font-bold tracking-tight">{title}</h1>
          {/* Hidden, not removed, so a failed attempt keeps what was typed. */}
          <div hidden={loading || !!user} className="space-y-4">
            {children}
            <GoogleButton title={google} />
            <p className="text-sm text-muted-foreground">{footer}</p>
          </div>
          {(loading || user) && <Loader />}
        </div>
      </main>
    </div>
  );
}

export default AuthCard;
