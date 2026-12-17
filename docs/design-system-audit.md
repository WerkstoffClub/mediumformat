# Design system audit — colour (dark & light), type, components

December 2026 · storefront (`.mf`, `app/(site)/storefront.css`) and back office
(`.mfa`, `app/admin/admin.css`). Method: `/design:design-system audit` over the
source plus impeccable's rendered detector (`impeccable detect`, 390×844 and
1280×800) and hand-computed WCAG contrast for every text token.

## Summary
**Components reviewed:** 24 · **Issues found:** 14 (3 fixed in this pass) · **Score:** 64/100

The monochrome system is coherent and mostly token-driven, but it is really two
copies of one system, has no light theme at all, and its type scale has grown to
17 sizes.

## Colour

### Dark theme (the only theme today)
| Token | Value | On canvas `#0f0f0f` | On raised `#1a1a1a` | Verdict |
|---|---|---|---|---|
| `--ink` | `#fff` | 19.2:1 | 17.4:1 | ✅ |
| `--body` | `#b4b4b4` | 9.2:1 | 8.4:1 | ✅ |
| `--mute` (before) | `#6e6e6e` | **3.8:1** | **3.4:1** | ❌ fails AA for the labels, metadata and hints that use it (all < 18px) |
| `--mute` (now) | `#858585` | 5.2:1 | 4.7:1 | ✅ **fixed** — same grey family, one step lighter |
| success / danger / info / warning | | 8.5 / 5.1 / 5.3 / 9.0:1 | | ✅ |

The detector reported 30–45 low-contrast text nodes per storefront page before
the fix and **0** after it.

### Light theme
| Finding | Severity |
|---|---|
| There is **no light theme**. The storefront sets `data-theme="dark"` but no CSS reads it; both systems hard-code dark tokens on `.mf` / `.mfa`. | High (if light is wanted) |
| `app/layout.tsx` gives `<body>` Tailwind `bg-white text-zinc-900`, so any area outside `.mf` / `.mfa` (overscroll, print, error pages) flashes white. | Medium |
| `globals.css` defines `--color-mf-ink/bone/accent` (`#0b0b0b`, `#f7f5f0`, `#d6451f`) that nothing uses — a leftover warm-paper palette. | Low |
| Channels and Settings pages still use Tailwind light-mode utilities (`border-zinc-200`, `text-zinc-500`) inside the dark admin. | Low |

A light theme is cheap to add because nearly every colour goes through tokens:
one `[data-theme="light"]` block per system plus a toggle. A checked palette,
should you want it: canvas `#f7f5f0`, ink `#0b0b0b` (18.1:1), body `#4a4a4a`
(8.1:1), mute `#6b6b6b` (4.9:1). The old `#d6451f` accent is only 4.1:1 on that
paper, so it would be for large text and fills only. Status greens/blues need
darker light-mode steps (e.g. `#15803d`) to keep 4.5:1.

## Typography (impeccable `typeset`)
| Finding | Evidence | Status |
|---|---|---|
| Faces | Geist + Geist Mono, self-hosted by `next/font`; Mono is used for numbers/SKUs (earned). The detector flags Geist as an over-used face; it is the established brand face, so it stays. | Keep |
| Scale has drifted | Storefront uses **17** distinct sizes (9–40px); admin **12** (10–28px). Adjacent steps 11/12/13/14/15 do the same jobs on different screens. | Open |
| Labels too small | 10px uppercase labels (sidebar groups, table headers, stacked-table labels, mega-menu eyebrow, preview dot) | **Fixed** → 11px. 9px remains only on the chevron glyph and the cart badge. |
| Body size | Body copy is 14px in both systems; inputs are 16px on phones (no iOS zoom). | OK for dense UI |
| Tracking | Display tracking down to −0.06em on large headings (floor is −0.04em). | Open, minor |
| Line height | 10 different values; headings 1.1, body 1.45–1.75. | OK |
| Proposed role scale | `--fs-meta 11` · `--fs-small 12` · `--fs-body 14` · `--fs-lead 16` · `--fs-h3 20` · `--fs-h2 26` · `--fs-h1 32` · `--fs-display 40` | Open |

## Token coverage
| Category | Defined | Hard-coded values found |
|---|---|---|
| Colours | 21 per system (duplicated in `.mf` and `.mfa`) | 3 hex in storefront, 23 in admin (all but one are print/receipt styles on white paper, where that is intended); 24 `rgba()` literals |
| Spacing | none (no spacing tokens) | every padding/gap is a literal px value |
| Typography | 2 font tokens | 29 font-size declarations at 17 + 12 distinct sizes, no size tokens |
| Radius | 4–5 tokens | 2 literal radii |
| Elevation | `--e2`, `--e3` | — |
| Inline styles | — | 120+ `style={{…}}` in TSX, heaviest in account (21), catalog edit (14), order detail (13) |

## Naming consistency
| Issue | Where | Recommendation |
|---|---|---|
| Secondary button has two names | `btn-sec` (admin, 16 uses) vs `btn-secondary` (storefront, 8) | Adopt `btn-secondary` in both |
| Two copies of every token | `.mf` and `.mfa` repeat the same 21 values | Move shared tokens to one `:root` theme layer; scopes keep only overrides |
| `data-theme` attribute is dead | storefront layout | Either wire it to a light theme or remove it |
| Tailwind utilities beside the class system | channels, settings, root `<body>` | Port to `.panel` / `.pill` classes |

## Component completeness
| Component | States | Variants | Docs | Score |
|---|---|---|---|---|
| Button (primary / secondary / danger / link) | hover, disabled; no loading state | ✅ | ❌ | 6/10 |
| Input / select / textarea | focus; no error state style | ⚠️ | ❌ | 5/10 |
| Pill / status | ok, info, warn, danger | ✅ | ❌ | 8/10 |
| Panel + table (stacks on mobile) | hover, empty | ✅ | ❌ | 8/10 |
| KPI tile + delta | up / down / neutral / new | ✅ | ❌ | 8/10 |
| Charts (bar, ranked list) | empty, tooltip via `<title>`, text summary | ✅ | ❌ | 8/10 |
| Segmented control | on / off, 40px targets | ✅ | ❌ | 8/10 |
| Release card | hover; image fallback | ✅ | ❌ | 7/10 |
| Search overlay | idle, recent, loading, results, empty, error, keyboard nav | ✅ | ❌ | 9/10 |
| Nav: sidebar, admin tab bar, storefront tab bar, mega menu | active, focus | ✅ | ❌ | 8/10 |
| Toast / inline feedback | only `banner-ok`; no error banner | ⚠️ | ❌ | 4/10 |
| Modal / dialog | search only | ⚠️ | ❌ | 5/10 |

## Priority actions
1. **Decide on a light theme.** If yes: a single shared token layer with `[data-theme="dark"|"light"]`, a toggle, and the palette above. If no: drop the `data-theme` attribute and set `<body>` to the dark canvas.
2. **Collapse the type scale** to the 8 role tokens above and replace literal font sizes.
3. **Unify the systems**: one token file, `btn-secondary` everywhere, port the Tailwind remnants.
4. Add missing states: button loading, input error, error banner.
5. Move the heaviest inline styles (account, catalog edit, order detail) into classes.

## Fixed in this pass
- `--mute` raised from `#6e6e6e` to `#858585` in both systems: muted text now passes WCAG AA everywhere (5.2:1 on canvas).
- 10px labels lifted to 11px.
- Search field: no double focus ring (the whole search row is the field).
