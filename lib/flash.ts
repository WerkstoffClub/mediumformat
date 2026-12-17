import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";

// One-shot "flash" messages from server actions to the next render, shown as a
// Sonner toast by <Toasts>. Call flash() before redirect()/revalidatePath() in a
// server action; the layout reads it and the client clears the cookie once shown.
// Not httpOnly on purpose: the client deletes it after showing the toast.

export const FLASH_COOKIE = "mf_flash";

export type FlashKind = "success" | "error" | "info";
export type Flash = { id: string; kind: FlashKind; message: string };

export async function flash(message: string, kind: FlashKind = "success") {
  const store = await cookies();
  const value: Flash = { id: randomUUID(), kind, message };
  store.set(FLASH_COOKIE, JSON.stringify(value), {
    sameSite: "lax",
    path: "/",
    maxAge: 60,
  });
}

export async function readFlash(): Promise<Flash | null> {
  const raw = (await cookies()).get(FLASH_COOKIE)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Flash;
    return v && typeof v.message === "string" && typeof v.id === "string" ? v : null;
  } catch {
    return null;
  }
}
