"use client";

import Link from "next/link";
import { useDispatch } from "react-redux";
import AuthCard from "@/components/site/authCard";
import TextField from "@/components/site/textField";
import { Button } from "@/components/ui/button";
import { guestLoginHandler, loginHandler } from "@/store/slices/userSlice";
import { AppDispatch } from "@/store/store";

function Page() {
  const dispatch = useDispatch<AppDispatch>();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    dispatch(
      loginHandler({
        email: form.get("email") as string,
        password: form.get("password") as string,
      }),
    );
  };

  return (
    <AuthCard
      title="Log in"
      google="Login with Google"
      footer={
        <>
          New here?{" "}
          <Link href="/register" className="font-semibold text-link underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
        />
        <Button type="submit" className="w-full">
          Log in
        </Button>
      </form>
      <Button
        variant="outline"
        className="w-full"
        onClick={() => dispatch(guestLoginHandler())}
      >
        Continue as guest
      </Button>
    </AuthCard>
  );
}

export default Page;
