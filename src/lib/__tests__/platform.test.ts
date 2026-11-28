import { describe, expect, it } from "vitest";
import { eventToCombo, matchesCombo } from "../platform";

describe("platform keyboard combo helpers", () => {
  it("returns false from matchesCombo when KeyboardEvent.key is undefined", () => {
    const syntheticEvent = {
      key: undefined,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    } as unknown as KeyboardEvent;

    expect(matchesCombo(syntheticEvent, "mod+k")).toBe(false);
    expect(eventToCombo(syntheticEvent)).toBeNull();
  });

  it("matches valid keyboard combos", () => {
    const event = {
      key: "k",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    } as unknown as KeyboardEvent;

    expect(matchesCombo(event, "mod+k")).toBe(true);
    expect(eventToCombo(event)).toBe("mod+k");
  });
});
