import { describe, expect, it } from "vitest";
import { isSyntheticTestEmail } from "./accountEmail.js";

describe("isSyntheticTestEmail", () => {
  it.each([
    "player@skillrooms.local",
    "player@skillrooms.test",
    "player@example.com",
    "PLAYER@EXAMPLE.COM"
  ])("recognizes %s as synthetic", (email) => {
    expect(isSyntheticTestEmail(email)).toBe(true);
  });

  it.each(["player@example.test", "player@example.com.ng", "example.com", null, undefined])(
    "does not classify %s as synthetic",
    (email) => {
      expect(isSyntheticTestEmail(email)).toBe(false);
    }
  );
});
