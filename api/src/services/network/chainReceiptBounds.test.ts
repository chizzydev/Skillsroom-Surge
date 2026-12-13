import { afterEach, expect, it, vi } from "vitest";
import { dbPool } from "../../config/db.js";
import { createChainReceiptService } from "./chainReceiptService.js";

afterEach(() => vi.restoreAllMocks());

it("bounds a hung default reconciliation RPC before any receipt mutation", async () => {
  const query = vi.spyOn(dbPool, "query").mockResolvedValue({
    rows: [{ transaction_signature: "reserved-test-signature" }],
  } as never);
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const deadline = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    expect(milliseconds).toBe(10000);
    return timeout(25);
  });
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      expect(signal).toBeTruthy();
      const fail = () => reject(new Error("bounded RPC timeout"));
      if (signal?.aborted) fail();
      else signal?.addEventListener("abort", fail, { once: true });
    }),
  );
  await expect(createChainReceiptService().observe("timeout-lab-entitlement"))
    .rejects.toThrow("bounded RPC timeout");
  expect(deadline).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0]?.[0]).toContain("SELECT");
});
