import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { defaultLocale } from "@/i18n";
import { Providers } from "@/components/providers/SessionProvider";
import { SkipLink } from "@/components/ui/SkipLink";
import { DirProvider } from "@/components/ui/DirProvider";
import { CookieConsentBanner } from "@/components/ui/CookieConsentBanner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ShouldISay",
  description: "Tone analysis to help you communicate more thoughtfully",
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang={defaultLocale} dir="ltr" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <DirProvider />
        <Providers locale={defaultLocale}>
          <SkipLink />
          {children}
          <CookieConsentBanner />
        </Providers>
      </body>
    </html>
  );
}
