<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## UI stack

The look is our own monochrome system: read `DESIGN.md` before building UI.
There is no shadcn/ui here. Style with the scoped `.mf` / `.mfa` classes and
tokens, not the stock look of a component kit.

- Toasts: **Sonner** via `components/Toasts.tsx`. From a server action, call
  `await flash("Saved")` (`lib/flash.ts`) before `redirect`/`revalidatePath`.
- Animated figures (totals, KPIs): **NumberFlow** via `components/admin/Money.tsx`.
- Menus, dialogs, popovers, selects, drawers (when needed): **Base UI**
  (unstyled), styled with our classes. Never Vaul (unmaintained). Never a styled kit.
- Search / command palette (when needed): **cmdk**, styled with our classes.
- Flair: at most one effect, storefront homepage only, and it must respect
  reduced motion. Never in the back office.
- `npm install` needs `--legacy-peer-deps` (the nodemailer peer conflict with
  next-auth), the same as the Dockerfile.
