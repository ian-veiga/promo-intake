import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { NavLinks, NavLinksView, type NavItem } from "./_components/nav-links";
import "./globals.css";

export const metadata: Metadata = {
  title: "Promo Intake",
  description: "Envio e validação da planilha semanal de promoções.",
};

const NAV: NavItem[] = [
  { href: "/", label: "Enviar planilha" },
  // A batch page (/lotes/1) is a filtered view of the results, so it highlights "Resultados".
  { href: "/resultados", label: "Resultados", also: ["/lotes"] },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/vigentes", label: "Promoções vigentes" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-paper font-sans text-ink antialiased">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
        >
          Pular para o conteúdo
        </a>
        <header className="sticky top-0 z-20 bg-ink text-stone-100">
          <nav aria-label="Principal" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-2.5">
            <Link href="/" className="flex items-center gap-2.5">
              <span aria-hidden className="grid size-7 place-items-center rounded bg-paper font-mono text-[11px] font-medium text-ink">
                PI
              </span>
              <span className="leading-tight">
                <span className="block font-mono text-sm font-medium tracking-tight">promo·intake</span>
                <span className="block text-[11px] text-stone-400">Promoções → ERP</span>
              </span>
            </Link>
            {/* usePathname needs a Suspense boundary under cacheComponents; the fallback has no active item. */}
            <Suspense fallback={<NavLinksView items={NAV} pathname="" />}>
              <NavLinks items={NAV} />
            </Suspense>
          </nav>
        </header>
        <main id="conteudo" className="mx-auto max-w-6xl px-6 pb-16 pt-10">
          {children}
        </main>
      </body>
    </html>
  );
}
