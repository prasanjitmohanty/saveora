import type { Metadata } from "next";
import Link from "next/link";
import { siteUrl } from "@/lib/site";
import { linkClass } from "./_components/styles";
import "./globals.css";

// Read SITE_URL when rendering, so canonical URLs follow the deployment's configuration.
export function generateMetadata(): Metadata {
  return {
    metadataBase: siteUrl(),
    title: { default: "Saveora – verified UK Deals", template: "%s | Saveora" },
    description: "Verified Deals and current prices from UK retailers.",
  };
}

const navLinkClass =
  "inline-flex min-h-11 items-center font-medium text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline";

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
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="inline-flex min-h-11 items-center text-xl font-bold text-brand-700 hover:text-brand-800">
              Saveora
            </Link>
            <nav aria-label="Main">
              <ul className="flex flex-wrap gap-x-6">
                <li>
                  <Link href="/search" className={navLinkClass}>
                    All Deals
                  </Link>
                </li>
                <li>
                  <Link href="/#categories" className={navLinkClass}>
                    Categories
                  </Link>
                </li>
                <li>
                  <Link href="/how-we-rank" className={navLinkClass}>
                    How we rank
                  </Link>
                </li>
              </ul>
            </nav>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
          {children}
        </main>
        <footer className="border-t border-slate-200">
          <div className="mx-auto max-w-6xl space-y-2 px-4 py-6 text-sm text-slate-700">
            <p>Prices and availability come from retailers and can change at any time.</p>
            <p>
              We may earn commission when you buy through some retailer links.{" "}
              <Link href="/affiliate-disclosure" className={linkClass}>
                Affiliate disclosure
              </Link>{" "}
              ·{" "}
              <Link href="/contact" className={linkClass}>
                Contact and issue escalation
              </Link>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
