export type SurgeCompatibilityInput = {
  readyPlatform: string; readyRegion: string; readySkillLevel: string;
  demandPlatform: string; demandRegion: string; demandSkillLevel: string;
};
const n = (v: string) => v.trim().toLowerCase();
export function isSurgeCompatible(input: SurgeCompatibilityInput) {
  const rp=n(input.readyPlatform), dp=n(input.demandPlatform);
  const rr=n(input.readyRegion), dr=n(input.demandRegion);
  const rs=n(input.readySkillLevel), ds=n(input.demandSkillLevel);
  return (rp===dp || rp==="cross-play" || dp==="cross-play")
    && (rr===dr || rr==="any region" || dr==="any region")
    && (rs===ds || rs==="any" || ds==="any");
}
export function surgeCompatibilityScore(input: SurgeCompatibilityInput) {
  if (!isSurgeCompatible(input)) return -1;
  let score=0;
  if (n(input.readyPlatform)===n(input.demandPlatform)) score+=4;
  if (n(input.readyRegion)===n(input.demandRegion)) score+=3;
  if (n(input.readySkillLevel)===n(input.demandSkillLevel)) score+=2;
  return score;
}
