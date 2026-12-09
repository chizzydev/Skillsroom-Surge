import { describe, expect, it } from "vitest";
import { googleAuthRequestSchema, registerRequestSchema } from "./authValidator.js";

describe("authValidator", () => {
  it("accepts register payloads with referral codes", () => {
    const parsed = registerRequestSchema.parse({
      email: "player@example.com",
      username: "PlayerOne",
      password: "strongpassword123",
      password_confirm: "strongpassword123",
      referral_code: "SRAB12CD"
    });

    expect(parsed.referral_code).toBe("SRAB12CD");
  });

  it("rejects unsafe referral codes", () => {
    expect(() =>
      registerRequestSchema.parse({
        email: "player@example.com",
        username: "PlayerOne",
        password: "strongpassword123",
        password_confirm: "strongpassword123",
        referral_code: "bad code!"
      })
    ).toThrow();
  });

  it("accepts google auth payloads with referral codes", () => {
    const parsed = googleAuthRequestSchema.parse({
      id_token: "x".repeat(30),
      referral_code: "SRZZ99AA"
    });

    expect(parsed.referral_code).toBe("SRZZ99AA");
  });
});
