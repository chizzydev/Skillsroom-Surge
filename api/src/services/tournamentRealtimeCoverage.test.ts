import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./tournamentService.ts", import.meta.url), "utf8");

function serviceBlock(name: string) {
  const start = source.indexOf(`${name}: async`);
  expect(start).toBeGreaterThanOrEqual(0);
  const nextService = source.indexOf("\n  },\n\n  ", start + 1);
  return source.slice(start, nextService === -1 ? undefined : nextService);
}

describe("tournament realtime coverage", () => {
  it("emits realtime updates when host access changes", () => {
    const block = serviceBlock("grantHost");

    expect(block).toContain("emitNotificationCreated");
    expect(block).toContain("tournament.host.granted");
    expect(block).toContain("admin.queue.tournaments.changed");
  });

  it("emits realtime updates when host-managed event details change", () => {
    const block = serviceBlock("updateHostManagedEvent");

    expect(block).toContain("tournament.host.event_updated");
    expect(block).toContain("admin.queue.tournaments.changed");
  });
});
