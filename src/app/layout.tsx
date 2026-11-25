import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Saveora – compare UK retailer offers", template: "%s | Saveora" },
  description: "Compare current prices and availability from UK retailers.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB">
      <body className="flex min-h-screen flex-col bg-white font-sans text-slate-900 antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:text-slate-900"
        >
          Skip to main content
        </a>
        <header className="border-b border-slate-200">
          <div className="mx-auto max-w-4xl px-4 py-4">
            <Link href="/" className="text-xl font-bold text-brand-700 hover:text-brand-800">
              Saveora
            </Link>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
          {children}
        </main>
        <footer className="border-t border-slate-200">
          <p className="mx-auto max-w-4xl px-4 py-6 text-sm text-slate-700">
            Prices and availability come from retailers and can change at any time.
          </p>
        </footer>
      </body>
    </html>
  );
}
