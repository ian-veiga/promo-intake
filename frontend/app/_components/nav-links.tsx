"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string };

// Batch pages (/lotes/*) are reached from the upload page, so they highlight "Enviar planilha".
function isActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/" || pathname.startsWith("/lotes");
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinksView({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <div className="flex gap-1 text-sm">
      {items.map((item) => {
        const active = isActive(item.href, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 transition-colors ${
              active ? "bg-slate-900 font-medium text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname() ?? "";
  return <NavLinksView items={items} pathname={pathname} />;
}
