"use client";

import { SessionProvider } from "next-auth/react";
import { NextIntlClientProvider } from "next-intl";
import { ReactNode } from "react";
import { ThemeProvider } from "./ThemeProvider";

// Import all locale messages so NextIntlClientProvider has messages
// available during SSR (prevents "MISSING_MESSAGE: No messages were configured")
import enMessages from "@/messages/en.json";
import esMessages from "@/messages/es.json";
import frMessages from "@/messages/fr.json";
import deMessages from "@/messages/de.json";
import jaMessages from "@/messages/ja.json";
import zhMessages from "@/messages/zh.json";

const MESSAGES: Record<string, typeof enMessages> = {
  en: enMessages,
  es: esMessages,
  fr: frMessages,
  de: deMessages,
  ja: jaMessages,
  zh: zhMessages,
};

export function Providers({
  children,
  locale,
}: {
  children: ReactNode;
  locale: string;
}) {
  const messages = MESSAGES[locale] || MESSAGES.en;
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ThemeProvider>
        <SessionProvider>{children}</SessionProvider>
      </ThemeProvider>
    </NextIntlClientProvider>
  );
}
