import { cn } from "cn";

/**
 * The input styles for the whole app, from docs/04-design-master.md: 44 px tall so every field
 * is a valid tap target on the tablets recorders carry, daylit card fill, and a visible focus
 * ring because keyboard users fill these forms out. One source so a screen cannot forget the
 * focus state; `fieldInline` is the same control where the row sizes it instead of the field.
 */
const base =
  "rounded-md border bg-card px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

export const field = cn(base, "min-h-11 w-full");
export const fieldInline = cn(base, "min-h-11");
