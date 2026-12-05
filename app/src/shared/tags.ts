export const TAG_PRESETS = ["budget", "travel", "financial report", "delivery", "contract"];

export function parseTags(value: string): string[] {
  const tags = new Map<string, string>();
  for (const part of value.split(",")) {
    const tag = part.trim();
    const key = tag.toLowerCase();
    if (tag && !tags.has(key)) tags.set(key, tag);
  }
  return [...tags.values()];
}

export function toggleTag(value: string, preset: string): string {
  const tags = parseTags(value);
  const selected = tags.some((tag) => tag.toLowerCase() === preset.toLowerCase());
  return (selected ? tags.filter((tag) => tag.toLowerCase() !== preset.toLowerCase()) : [...tags, preset]).join(", ");
}
