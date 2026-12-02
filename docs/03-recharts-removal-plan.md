# Recharts removal plan (contingency)

**Superseded in two places on 2026-10-14 (SRS v1.3.2) while the rest of this file stays as the record.** First, the webfont named as "does not get cut" below no longer ships: `04-design-master.md` sets a system font stack, so `@fontsource-variable/geist` is deleted and the 74.6 kB of font files left the payload entirely. Second, the `shadcn` package moved from `dependencies` to `devDependencies`, because `src/index.css` imports its stylesheet so the build needs it while no bundle ever contained it. Note also that this file keeps its original em dashes as written prose from 2026-10-12; the prose gate covers `docs/01` and `docs/02` only, and the dash-free rule otherwise applies to new text.

**Status: executed 2026-10-12 (SRS v1.3.1).** The trigger below never fired — recharts was cut while the only importer was the §3.7 measurement fixture, which was cheaper than cutting it after the real S-02 had spread `ChartContainer` usage. Result, same fixture and command: JS chunk 269.5 kB raw / **87.0 kB gzipped**, CSS 40.6 / 8.1, first-paint **95.0 kB gzipped** (was 199.5 kB), 2,018 modules, `tsc -b` clean. The two components live in `app/src/components/charts.tsx`; `chart.tsx` and the dependency are gone. Everything below is the plan as written, kept as the record.

**Decided in SRS §3.3:** recharts stays for v1.3 — the dashboard must read like a real agency
product, and MR-3 needs three bars. Acceptance criterion 14 caps first-paint at **250 kB
gzipped**; current build measures **199.5 kB** (§3.7), so there is headroom today.

**This plan exists for one trigger only: acceptance criterion 14 fails**, i.e. a build's
first-paint payload crosses 250 kB gzipped, or municipal-link testing (assumption [A5],
a 1.6 Mbps shared link) shows real first-render pain that bundle splitting alone does not fix.

## Why recharts is the first thing to cut

From SRS §3.3, measured: 9 MB direct, plus `@reduxjs/toolkit`, `react-redux`, `redux`,
`immer`, `reselect`, `es-toolkit` (13 MB), `victory-vendor` and 11 d3 packages behind it.
For three bars and one line chart. It is the single largest runtime dependency in the
frontend and the only one whose job a ~2 kB hand-rolled SVG can replicate for MR-3's actual
shapes (3-bar rollup; 12-month line trend).

## What replaces it (only when triggered)

Two hand-rolled components, no dependencies:

1. **`RollupBars`** — SVG `<rect>`s sized from three numbers (Approved / Disapproved /
   Pending), using the existing `--color-approved` / `--color-pending` / `--color-disapproved`
   CSS variables from the chart config. Keyboard-summable `aria-label` on the chart root;
   MR-3 needs the count readable, not an exported image.
2. **`MonthlyTrend`** — SVG `<polyline>` per series over the 12-month data, tooltip via
   `<title>` or the existing shadcn tooltip pattern on hover targets.

Both are built against the mock data in `app/src/App.tsx` first, with the real API shape
decided when S-09 lands. Estimated added JS: under 3 kB gzipped.

## What does NOT get cut

- `cn` (shadcn-ui's official compiled merge util), `radix-ui`, `lucide-react`,
  `class-variance-authority`, `tw-animate-css`, `@fontsource-variable/geist` — these are the
  actual UI working set and small.
- Geist webfont (74.6 kB raw): if payload is the problem, swap the 5 unicode ranges for the
  latin range only before touching charts.

## Steps when the trigger fires

1. Rebuild the two components against `App.tsx` mock data; visual parity at S-02's
   breakpoint set (§6.4: no horizontal scroll at 1280 px, usable at tablet width).
2. Swap imports in `App.tsx`; delete `recharts` and the `Chart*` shadcn components that
   exist only for it (`chart.tsx` is recharts-specific).
3. `bun run build`; record the new payload in §3.7 alongside the old number so the panel
   sees the regression test, not a silent swap.
4. Re-run the §3.7 table and, if the drop is >20 kB, update assumption [A5]'s margin note.
5. Update SRS §3.3: recharts moves from the dependency table to §3.4's excluded table with
   "payload cap breach on <date>" as the recorded trigger.

## What would make this a mistake later

If by then the dashboard has grown beyond MR-3 (interactive drilldowns, brush/zoom, stacked
areas), re-adding recharts *incrementally behind a dynamic `import()` per chart screen* is
the better answer than hand-rolling interactions. The plan's purpose is to keep the
default-landing dashboard (S-02) lean; it does not ban rich charts on later screens.
