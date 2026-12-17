# Medium Format — design system

Monochrome, dark, record-sleeve calm. The look comes from black-on-black
surfaces, thin hairlines and white type. Colour is used only for status. Agents:
build new UI from these tokens and the existing classes. Do **not** add the stock
shadcn/ui look, gradients, glows or extra brand colours.

## Where it lives

| Surface | Scope class | File | Notes |
|---|---|---|---|
| Storefront | `.mf` | `app/(site)/storefront.css` | "monochrome v2.0", dark (`data-theme="dark"`) |
| Back office | `.mfa` | `app/admin/admin.css` | "monochrome v2.2" |
| Global | — | `app/globals.css` | Tailwind v4 import, Geist fonts |

Every rule is scoped under its shell class, so semantic class names (`.panel`,
`.chip`, `.kpi` …) never collide with Tailwind utilities. Put new styles in the
matching file under the same scope. Don't add new global CSS.

## Tokens (shared by `.mf` and `.mfa`)

| Token | Value | Use |
|---|---|---|
| `--canvas` | `#0f0f0f` | page background |
| `--surface` | `#0e0e0e` | panels, sidebar |
| `--raised` | `#1a1a1a` | hover, popovers, toasts |
| `--hairline` | `#2a2a2a` | every border, 1px |
| `--ink` | `#fff` | headings, primary text, primary button fill |
| `--body` | `#b4b4b4` | body copy |
| `--mute` | `#6e6e6e` | labels, meta, placeholders |
| `--accent` / `--accent-text` | `#fff` / `#000` | primary action (white button, black text) |
| `--success` / `--info` / `--warning` / `--danger` | `#22c55e` / `#3b82f6` / `#f59e0b` / `#ef4444` | status only, with the `-t` 12% tints as backgrounds |
| `--r-sm` `--r-md` `--r-lg` `--r-pill` | 4 / 6 / 8 / 999px | radius. Keep corners small. |
| `--e3` | `0 8px 24px rgba(0,0,0,.7)` | the only elevation for overlays |

Brand red `--color-mf-accent: #d6451f` exists in `globals.css`. It is reserved
for brand moments and is not used in the UI.

## Type

- **UI:** Geist (`--ui`). **Numbers / codes / SKUs:** Geist Mono or `.mono`
  (tabular numerals).
- Sizes in practice: 13–14px body, 11–12px labels, 16px sub-heads, 26–32px page
  titles. Titles use tight tracking (`-0.03em`).
- Eyebrows and group labels: 11px, uppercase, `letter-spacing: .08em`, `--mute`.
- Money is always `IDR 850,000` (`formatIdr` in `lib/format.ts`).

## Components (reuse these classes)

- Buttons: `.btn-primary` (white fill, black text), `.btn-sec` (hairline outline).
- Back office: `.panel` / `.panel-hdr` / `.panel-title` / `.panel-body`,
  `.kpis` + `.kpi` / `.kpi-lbl` / `.kpi-val`, `.greet*` page header, `.kv` rows,
  `PageShell` component.
- Storefront: `.nav`, `.mega` menus, `ReleaseCard`, `.chip` filters, `.sum-*`
  cart summary.

## Motion

Short and quiet: 120–200ms ease-out on hover and open/close. No decorative
looping animation in the back office. Respect `prefers-reduced-motion`.

## UI libraries

See "UI stack" in `AGENTS.md` for which libraries to reach for.
