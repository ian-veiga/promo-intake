import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { NavLinks, NavLinksView } from "./_components/nav-links";
import "./globals.css";

export const metadata: Metadata = {
  title: "Promo Intake",
  description: "Envio e validação da planilha semanal de promoções.",
};

const NAV = [
  { href: "/", label: "Enviar planilha" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/vigentes", label: "Promoções vigentes" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
          <nav className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span aria-hidden className="grid size-7 place-items-center rounded-md bg-slate-900 text-xs font-bold text-white">
                PI
              </span>
              Promo Intake
            </Link>
            {/* usePathname needs a Suspense boundary under cacheComponents; the fallback has no active item. */}
            <Suspense fallback={<NavLinksView items={NAV} pathname="" />}>
              <NavLinks items={NAV} />
            </Suspense>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
