"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useSafeTranslations } from "@/lib/useSafeTranslations";

export function SkipLink() {
  const t = useSafeTranslations();

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `
      .skip-link {
        position: absolute;
        left: -9999px;
        top: auto;
        width: 1px;
        height: 1px;
        overflow: hidden;
        z-index: -9999;
      }
      .skip-link:focus {
        position: static;
        width: auto;
        height: auto;
        overflow: visible;
        z-index: 9999;
        padding: 1rem;
        background: #000;
        color: #fff;
        border-radius: 4px;
        text-decoration: underline;
      }
    `;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, []);

  return (
    <a
      href="#main-content"
      className="skip-link"
      aria-label={t("aria.skipToContent")}
    >
      {t("aria.skipToContent")}
    </a>
  );
}
