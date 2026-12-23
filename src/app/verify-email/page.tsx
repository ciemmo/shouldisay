// src/app/verify-email/page.tsx
// Email verification page - handles token verification and pending state

import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { VerifyEmailClient } from "./VerifyEmailClient";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: { token?: string };
}) {
  const { token } = await searchParams;
  const session = await auth();

  // If already verified, redirect to dashboard
  if (session?.user?.emailVerified) {
    redirect("/dashboard/analyze");
  }

  return (
    <Suspense fallback={<div>Loading...</div>}>
      <VerifyEmailClient
        initialToken={token}
        isLoggedIn={!!session}
        userEmail={session?.user?.email ?? undefined}
      />
    </Suspense>
  );
}
