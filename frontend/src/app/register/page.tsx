"use client";

import Link from "next/link";
import { useDispatch } from "react-redux";
import AuthCard from "@/components/site/authCard";
import TextField from "@/components/site/textField";
import { Button } from "@/components/ui/button";
import { registerHandler } from "@/store/slices/userSlice";
import { AppDispatch } from "@/store/store";

function Page() {
  const dispatch = useDispatch<AppDispatch>();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    dispatch(
      registerHandler({
        name: form.get("name") as string,
        email: form.get("email") as string,
        password: form.get("password") as string,
      }),
    );
  };

  return (
    <AuthCard
      title="Create an account"
      google="Register with Google"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-link underline underline-offset-4">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Name" name="name" autoComplete="name" />
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <TextField
          label="Password (at least 8 characters)"
          name="password"
          type="password"
          minLength={8}
          autoComplete="new-password"
        />
        <Button type="submit" className="w-full">
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}

export default Page;
