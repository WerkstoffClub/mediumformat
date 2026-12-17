"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Disc3,
  Package,
  ScanBarcode,
  Receipt,
  Users,
  MessageSquare,
  Megaphone,
  Newspaper,
  Cable,
  BarChart3,
  Settings,
  FileText,
  Truck,
  Menu,
  type LucideIcon,
} from "lucide-react";

type Item = { href: string; label: string; icon: LucideIcon };
type Group = { title: string; items: Item[] };

const GROUPS: Group[] = [
  {
    title: "Overview",
    items: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    title: "Catalog",
    items: [
      { href: "/admin/catalog", label: "Catalog", icon: Disc3 },
      { href: "/admin/inventory", label: "Inventory", icon: Package },
      { href: "/admin/purchase-orders", label: "Purchase orders", icon: FileText },
      { href: "/admin/suppliers", label: "Suppliers", icon: Truck },
    ],
  },
  {
    title: "Selling",
    items: [
      { href: "/admin/pos", label: "POS", icon: ScanBarcode },
      { href: "/admin/orders", label: "Orders", icon: Receipt },
      { href: "/admin/customers", label: "Customers", icon: Users },
    ],
  },
  {
    title: "Engage",
    items: [
      { href: "/admin/messages", label: "Messages", icon: MessageSquare },
      { href: "/admin/marketing", label: "Marketing", icon: Megaphone },
      { href: "/admin/news", label: "News", icon: Newspaper },
    ],
  },
  {
    title: "Operations",
    items: [
      { href: "/admin/channels", label: "Channels", icon: Cable },
      { href: "/admin/reports", label: "Analytics", icon: BarChart3 },
      { href: "/admin/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="sb-nav">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <div className="sb-group">{group.title}</div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sb-item${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon strokeWidth={1.6} />
                <span className="sb-txt">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

const ALL = GROUPS.flatMap((g) => g.items);
const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(href + "/");

/** Current section name for the top bar (the mobile header has no sidebar). */
export function AdminCrumb() {
  const pathname = usePathname();
  const current = ALL.find((i) => isActive(pathname, i.href));
  return <span className="c-ink">{current?.label ?? "Back office"}</span>;
}

const TABS: Item[] = [
  { href: "/admin/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/admin/pos", label: "POS", icon: ScanBarcode },
  { href: "/admin/orders", label: "Orders", icon: Receipt },
  { href: "/admin/inventory", label: "Stock", icon: Package },
];

/** Thumb-reach bottom bar for phones; "More" opens the full sidebar drawer. */
export function AdminTabBar() {
  const pathname = usePathname();
  const inTabs = TABS.some((t) => isActive(pathname, t.href));
  return (
    <nav className="tabbar" aria-label="Quick navigation">
      {TABS.map((t) => {
        const Icon = t.icon;
        const active = isActive(pathname, t.href);
        return (
          <Link key={t.href} href={t.href} className={`tab${active ? " active" : ""}`} aria-current={active ? "page" : undefined}>
            <Icon strokeWidth={1.7} aria-hidden="true" />
            <span>{t.label}</span>
          </Link>
        );
      })}
      <a href="#adminnav" className={`tab${inTabs ? "" : " active"}`}>
        <Menu strokeWidth={1.7} aria-hidden="true" />
        <span>More</span>
      </a>
    </nav>
  );
}

/**
 * Copies each table's column headers onto its cells as data-label, so the
 * stacked mobile table layout can show "Status", "Total"… beside each value.
 */
export function TableLabels() {
  const pathname = usePathname();
  useEffect(() => {
    const label = () => {
      document.querySelectorAll<HTMLTableElement>(".mfa table.atable").forEach((t) => {
        const heads = Array.from(t.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
        t.querySelectorAll("tbody tr").forEach((tr) =>
          Array.from(tr.children).forEach((td, i) => {
            if (heads[i] && !td.hasAttribute("data-label")) td.setAttribute("data-label", heads[i]);
          }),
        );
      });
    };
    label();
    const mo = new MutationObserver(label);
    const root = document.querySelector(".mfa .content");
    if (root) mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [pathname]);
  return null;
}
