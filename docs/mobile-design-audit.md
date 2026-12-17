# Mobile design audit — storefront & back office (Dec 2026)

Most visitors and staff use phones, so every page was checked at iPhone 13 size
(390×844) with Playwright, against the ui-ux-pro-max UX rules (touch targets,
mobile keyboards, sticky navigation) and the impeccable `adapt` / craft-floor
checklists. The monochrome identity was kept: this is a refinement, not a redesign.

## Findings and fixes

### Storefront
| # | Finding | Severity | Fix |
|---|---------|----------|-----|
| 1 | Shop / Formats / News / Wholesale menu is hidden under 768px with no replacement — only reachable from the footer | Critical | Bottom tab bar: Home · Shop · News · Cart (with count) · Account |
| 2 | Release grid drops to **1 column** under 420px: one record per screen, ~22,000px home page | High | 2-up grid with tighter gutters (home page ~3,500px) |
| 3 | Announcement bar breaks into four squashed columns | High | One centred line; the secondary link is hidden on phones |
| 4 | "Add to cart" scrolls off-screen under the cover | High | Sticky add-to-cart bar above the tab bar on release pages |
| 5 | Inputs at 14px make iOS Safari zoom on focus | Medium | 16px form text on phones |
| 6 | Logo ~65px wide, icon buttons 38px | Medium | Larger wordmark, 44px touch targets |
| 7 | Cart line squeezes the title into one word per line | Medium | Cover + title on top, quantity + price row underneath; 40px stepper |
| 8 | Phone field opens the text keyboard | Low | `type="tel"` + `inputMode="tel"` |

### Back office
| # | Finding | Severity | Fix |
|---|---------|----------|-----|
| 1 | Every table has `min-width: 720px` → sideways scrolling on every list | Critical | Tables stack into cards on phones; column headers are copied onto each cell as labels automatically (`TableLabels`) |
| 2 | Navigation only via the hamburger drawer | High | Bottom tab bar: Home · POS · Orders · Stock · More (opens the drawer) |
| 3 | Breadcrumb always reads "Back office" | Medium | Shows the current section |
| 4 | Shell uses `100vh` (jumps behind mobile browser chrome) | Medium | `100dvh` + safe-area padding |
| 5 | 14px inputs zoom on iOS; buttons < 44px | Medium | 16px inputs and 44px buttons on phones |
| 6 | Notifications bell does nothing | Low | Now opens Messages |
| 7 | Dashboard was a placeholder; Reports was "Coming soon" | — | New dashboard + Analytics (below) |

## New: Analytics (`/admin/reports`)
- **Visitors** — cookieless, first-party page-view tracking (`PageView` table,
  `/api/track` beacon). Visitors, page views, conversion, bounce rate, daily chart,
  top pages, traffic sources, shopping funnel, devices, countries. No IP address
  or user agent is stored; visitor ids are hashed and rotate daily.
- **Finance** (admin only, `reports.financial`) — net sales, gross profit and
  margin (cost of goods from purchase-order unit costs), average order, awaiting
  payment, a profit & loss breakdown, sales by channel, payment methods, top releases.
- 7 / 30 / 90-day ranges compared with the previous period, Jakarta time.

## Database change
Run once on the server: `npx prisma db push`, or apply
`prisma/sql/add_page_views.sql` (idempotent).
