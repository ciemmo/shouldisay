// src/app/(auth)/login/forgot-password/page.tsx
// Forgot password page - enter email to receive reset link

import { Suspense } from "react";
import { ForgotPasswordForm } from "./ForgotPasswordForm";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center p-4">Loading...</div>}>
      <ForgotPasswordForm />
    </Suspense>
  );
}