import { useId } from "react";
import { parseTags, TAG_PRESETS, toggleTag } from "../shared/tags";
import { field } from "./field";
import { Button } from "./ui/button";

export function TagField({ value, onChange, error }: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const id = useId();
  const tags = parseTags(value);
  return (
    <fieldset className="min-w-0 space-y-3 border-t pt-4">
      <legend className="px-1 text-base font-semibold">Tags <span className="text-sm font-normal text-muted-foreground">(optional)</span></legend>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">Choose suggested tags or enter your own below. Click a selected suggestion to remove it.</p>
      <div aria-label="Suggested tags" className="flex flex-wrap gap-2">
        {TAG_PRESETS.map((preset) => {
          const selected = tags.some((tag) => tag.toLowerCase() === preset.toLowerCase());
          return (
            <Button key={preset} type="button" variant={selected ? "default" : "outline"}
              className="min-h-11" aria-pressed={selected} disabled={!selected && tags.length >= 20}
              onClick={() => onChange(toggleTag(value, preset))}>
              {preset}
            </Button>
          );
        })}
      </div>
      <label className="block min-w-0 space-y-1.5 text-sm font-medium">
        All tags
        <input name="tags" className={field} value={value} onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)} aria-describedby={`${id}-help ${id}-limit${error ? ` ${id}-error` : ""}`} />
      </label>
      <p id={`${id}-limit`} className="text-xs text-muted-foreground">Separate tags with commas. Up to 20 tags, 60 characters each.</p>
      <p role="status" className="text-xs text-muted-foreground tabular-nums">{tags.length} of 20 tags selected</p>
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
    </fieldset>
  );
}
