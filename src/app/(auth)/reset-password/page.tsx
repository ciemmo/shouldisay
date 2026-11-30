// src/app/(auth)/reset-password/page.tsx
// Reset password page - validates token and allows new password input

import { Suspense } from "react";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center p-4">Loading...</div>}>
      <ResetPasswordForm />
    </Suspense>
  );
}