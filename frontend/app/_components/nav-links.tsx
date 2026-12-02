"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; also?: string[] };

function isActive(item: NavItem, pathname: string): boolean {
  const prefixes = [item.href, ...(item.also ?? [])];
  if (item.href === "/") return pathname === "/";
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function NavLinksView({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <ul className="flex flex-wrap gap-1 text-sm">
      {items.map((item) => {
        const active = isActive(item, pathname);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`block rounded-md px-3 py-2 transition-colors ${
                active ? "bg-paper font-medium text-ink" : "text-stone-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname() ?? "";
  return <NavLinksView items={items} pathname={pathname} />;
}
