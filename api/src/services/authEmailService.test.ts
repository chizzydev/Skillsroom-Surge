import { afterEach, describe, it, expect, vi } from "vitest";
vi.mock("../config/env.js", () => ({
  env: {
    RESEND_API_KEY: "unit-key-no-provider-access",
    RESEND_FROM_EMAIL: "noreply@example.com",
  },
}));
import { sendVerificationEmail } from "./authEmailService.js";
import { BoundedResend } from "../utils/boundedResend.js";
afterEach(() => vi.unstubAllGlobals());
describe("release auth email delivery", () => {
  it("does not report a provider rejection as a successful verification email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              name: "validation_error",
              message: "private provider diagnostic",
            }),
            { status: 422 },
          ),
      ),
    );
    await expect(
      sendVerificationEmail({
        email: "test@example.com",
        verificationUrl: "https://example.com/verify",
      }),
    ).rejects.toMatchObject({ code: "AUTH_EMAIL_DELIVERY_FAILED" });
  });
  it("accepts a confirmed provider result and supplies a bounded abort signal", async () => {
    const gateway = vi.fn(async (_input: unknown, options: RequestInit) => {
      expect(options.signal).toBeInstanceOf(AbortSignal);
      return new Response(JSON.stringify({ id: "accepted" }), { status: 200 });
    });
    vi.stubGlobal("fetch", gateway);
    await expect(
      sendVerificationEmail({
        email: "test@example.com",
        verificationUrl: "https://example.com/verify",
      }),
    ).resolves.toBe(true);
  });
  it("aborts an unresponsive provider without retrying an ambiguous email", async () => {
    const gateway = vi.fn(
      (_input: unknown, options: RequestInit) =>
        new Promise((_resolve, reject) =>
          options.signal?.addEventListener("abort", () =>
            reject(Error("aborted")),
          ),
        ),
    );
    vi.stubGlobal("fetch", gateway);
    const client = new BoundedResend("unit-key-no-provider-access", 20);
    const result = await client.emails.send({
      from: "noreply@example.com",
      to: "test@example.com",
      subject: "test",
      text: "test",
    });
    expect(result.error).toBeTruthy();
    expect(gateway).toHaveBeenCalledTimes(1);
  });
});
