"use client";

import { useEffect, useRef } from "react";
import { Toaster, toast } from "sonner";
import type { Flash } from "@/lib/flash";

// Sonner toaster styled with the monochrome tokens of whichever shell renders it
// (.mf storefront or .mfa back office). Shows the server-set flash message once.
export function Toasts({ flash }: { flash: Flash | null }) {
  const shown = useRef(new Set<string>());

  useEffect(() => {
    if (!flash || shown.current.has(flash.id)) return;
    shown.current.add(flash.id);
    document.cookie = "mf_flash=; Max-Age=0; path=/";
    if (flash.kind === "error") toast.error(flash.message);
    else if (flash.kind === "info") toast.info(flash.message);
    else toast.success(flash.message);
  }, [flash]);

  return (
    <Toaster
      theme="dark"
      position="bottom-right"
      closeButton
      toastOptions={{
        style: {
          background: "var(--raised)",
          color: "var(--ink)",
          border: "1px solid var(--hairline)",
          borderRadius: "var(--r-md)",
          boxShadow: "var(--e3)",
          fontFamily: "var(--ui)",
          fontSize: 13,
        },
      }}
    />
  );
}
