import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = { title: "HR Trust" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-950">
        <header className="border-b border-slate-200 bg-white px-6 py-4 font-semibold">
          HR Trust
        </header>
        {children}
      </body>
    </html>
  );
}
