import { expect, test } from "bun:test";
import { parseTags, TAG_PRESETS, toggleTag } from "../src/shared/tags";

test("suggested tags satisfy registration length limits and start unselected", () => {
  expect(parseTags("")).toEqual([]);
  expect(TAG_PRESETS.every((tag) => tag.length > 0 && tag.length <= 60)).toBe(true);
  expect(new Set(TAG_PRESETS).size).toBe(TAG_PRESETS.length);
});

test("adding and removing a preset preserves custom tags", () => {
  const added = toggleTag("local project, custom", "budget");
  expect(parseTags(added)).toEqual(["local project", "custom", "budget"]);
  expect(parseTags(toggleTag(added, "budget"))).toEqual(["local project", "custom"]);
});

test("typed presets are recognized without duplicates regardless of capitalization", () => {
  expect(parseTags(" Budget, budget, , TRAVEL, Travel ")).toEqual(["Budget", "TRAVEL"]);
  expect(toggleTag("Budget, custom", "budget")).toBe("custom");
});

test("tags over server limits remain intact for validation rather than being silently dropped", () => {
  const many = Array.from({ length: 21 }, (_, i) => `tag ${i}`).join(",");
  expect(parseTags(many)).toHaveLength(21);
  expect(parseTags("x".repeat(61))[0]).toHaveLength(61);
});
