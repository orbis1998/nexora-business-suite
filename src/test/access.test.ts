import { describe, expect, it } from "vitest";
import { workspaceHome } from "@/lib/nexora/access";

describe("workspace entry", () => {
  it("opens the platform dashboard for an administrator", () => {
    expect(workspaceHome({ isAdmin: true, claimOpen: false })).toBe("/admin");
  });

  it("opens the platform dashboard while the first administrator role is still available", () => {
    expect(workspaceHome({ isAdmin: false, claimOpen: true })).toBe("/admin");
  });

  it("opens the establishment space for every other member", () => {
    expect(workspaceHome({ isAdmin: false, claimOpen: false })).toBe("/dashboard");
  });
});
