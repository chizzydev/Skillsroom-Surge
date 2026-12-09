import { describe, expect, it } from "vitest";
import { manualStreamingAccountIdentity } from "./streamingAccountService.js";

describe("streaming account service", () => {
  it("scopes manual public channel identities to each Skillsroom user", () => {
    const channelUrl = "https://www.youtube.com/@skillsroom";

    expect(manualStreamingAccountIdentity("youtube", channelUrl, "user-a")).toBe("manual:user-a:@skillsroom");
    expect(manualStreamingAccountIdentity("youtube", channelUrl, "user-b")).toBe("manual:user-b:@skillsroom");
    expect(manualStreamingAccountIdentity("youtube", channelUrl, "user-a")).toBe(manualStreamingAccountIdentity("youtube", channelUrl, "user-a"));
  });

  it("supports user-scoped manual Kick channel identities", () => {
    const channelUrl = "https://kick.com/skillsroom";

    expect(manualStreamingAccountIdentity("kick", channelUrl, "user-a")).toBe("manual:user-a:skillsroom");
    expect(manualStreamingAccountIdentity("kick", channelUrl, "user-b")).toBe("manual:user-b:skillsroom");
  });
});
