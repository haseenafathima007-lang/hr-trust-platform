import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { PresentMode } from "@/components/ui/PresentMode";
import { Toaster } from "@/components/ui/Toaster";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "HR Trust", template: "%s · HR Trust" },
  description:
    "Turn messy HR data into one trusted, protected employee record.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-950">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <header className="border-b border-slate-200 bg-white px-4 py-3 font-semibold sm:px-6">
          <Link href="/" className="inline-flex min-h-11 items-center gap-2">
            <svg aria-hidden="true" viewBox="0 0 32 32" className="h-6 w-6">
              <rect width="32" height="32" rx="7" className="fill-sky-800" />
              <path
                d="M9 16.5l5 5 9-11"
                fill="none"
                stroke="white"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            HR Trust
          </Link>
        </header>
        <div id="main">{children}</div>
        <Toaster />
        <Suspense fallback={null}>
          <PresentMode />
        </Suspense>
      </body>
    </html>
  );
}
