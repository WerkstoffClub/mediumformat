"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// Sends one beacon per storefront page view to /api/track. Cookieless:
// the session id lives in sessionStorage and dies with the tab.
export function Analytics() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || last.current === pathname) return;
    const firstView = last.current === null;
    last.current = pathname;
    if (navigator.webdriver) return;

    let sid = sessionStorage.getItem("mf_sid");
    if (!sid) {
      sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem("mf_sid", sid);
    }
    const utm = new URLSearchParams(window.location.search).get("utm_source") ?? "";
    const payload = JSON.stringify({
      path: pathname,
      referrer: firstView ? document.referrer : "",
      sid,
      utm,
    });
    if (!navigator.sendBeacon?.("/api/track", payload)) {
      fetch("/api/track", { method: "POST", body: payload, keepalive: true }).catch(() => {});
    }
  }, [pathname]);

  return null;
}
