import { describe, expect, it } from "vitest";
import { isSurgeCompatible, surgeCompatibilityScore } from "./surgeMatching.js";
describe("surge matching", () => {
  const base={readyPlatform:"Mobile",readyRegion:"Nigeria",readySkillLevel:"competitive",demandPlatform:"Mobile",demandRegion:"Nigeria",demandSkillLevel:"competitive"};
  it("exact match scores highest",()=>expect(surgeCompatibilityScore(base)).toBe(9));
  it("allows cross-play",()=>expect(isSurgeCompatible({...base,readyPlatform:"Cross-play"})).toBe(true));
  it("allows any region",()=>expect(isSurgeCompatible({...base,readyRegion:"Any region"})).toBe(true));
  it("allows any skill",()=>expect(isSurgeCompatible({...base,readySkillLevel:"any"})).toBe(true));
  it("rejects platform mismatch",()=>expect(isSurgeCompatible({...base,readyPlatform:"PC"})).toBe(false));
  it("rejects region mismatch",()=>expect(isSurgeCompatible({...base,readyRegion:"Europe"})).toBe(false));
  it("rejects skill mismatch",()=>expect(isSurgeCompatible({...base,readySkillLevel:"beginner"})).toBe(false));
  it("wildcard ranks below exact",()=>expect(surgeCompatibilityScore({...base,readyRegion:"Any region"})).toBeLessThan(9));
});
