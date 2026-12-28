"use client";

import { useEffect } from "react";

// Locales that use right-to-left text direction
const rtlLocales = new Set(["ar", "he"]);

/**
 * Sets the dir attribute on the document element based on the locale stored
 * in the NEXT_LOCALE cookie (set by next-intl middleware). Reads the cookie
 * directly in useEffect to avoid SSR errors during static prerendering
 * when next-intl context isn't yet available.
 */
export function DirProvider() {
  useEffect(() => {
    const cookie = document.cookie
      .split("; ")
      .find((row) => row.startsWith("NEXT_LOCALE="));
    const locale = cookie ? cookie.split("=")[1] : "en";
    document.documentElement.dir = rtlLocales.has(locale) ? "rtl" : "ltr";
  }, []);

  return null;
}
