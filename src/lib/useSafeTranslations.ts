"use client";

import { useTranslations as useNextIntlTranslations } from "next-intl";

/**
 * useSafeTranslations wraps next-intl's useTranslations.
 *
 * useTranslations is called unconditionally during render (complying with the
 * Rules of Hooks). NextIntlClientProvider now passes messages to its context
 * (see Providers), so useTranslations works during SSR and on the client
 * without throwing "MISSING_MESSAGE: No messages were configured."
 */
export function useSafeTranslations(scope?: string) {
  return useNextIntlTranslations(scope);
}
