"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Tab = { href: string; label: string; icon: React.ReactNode; match: (p: string) => boolean };

const I = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

const TABS: Tab[] = [
  { href: "/", label: "Home", match: (p) => p === "/", icon: I(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />) },
  {
    href: "/shop",
    label: "Shop",
    match: (p) => p.startsWith("/shop") || p.startsWith("/releases"),
    icon: I(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></>),
  },
  { href: "/news", label: "News", match: (p) => p.startsWith("/news"), icon: I(<><path d="M4 5h13v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><path d="M17 9h3v10a2 2 0 0 1-2 2M8 9h5M8 13h5M8 17h3" /></>) },
  { href: "/cart", label: "Cart", match: (p) => p.startsWith("/cart") || p.startsWith("/checkout"), icon: I(<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0" />) },
  { href: "/account", label: "Account", match: (p) => p.startsWith("/account") || p.startsWith("/wholesale"), icon: I(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>) },
];

/** Bottom navigation for phones — the storefront's primary device. */
export function SiteTabBar({ cartCount }: { cartCount: number }) {
  const pathname = usePathname() ?? "/";
  return (
    <nav className="mtab" aria-label="Main">
      {TABS.map((t) => {
        const active = t.match(pathname);
        return (
          <Link key={t.href} href={t.href} className={`mtab-item${active ? " is-on" : ""}`} aria-current={active ? "page" : undefined}>
            <span className="mtab-icon">
              {t.icon}
              {t.href === "/cart" && cartCount > 0 && (
                <span className="mtab-badge" aria-label={`${cartCount} items`}>{cartCount}</span>
              )}
            </span>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
