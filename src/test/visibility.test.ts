import { describe, expect, it } from "vitest";
import { isListedForCustomers } from "@/lib/nexora/visibility";

describe("customer listing rule", () => {
  it("lists only active approved businesses", () => {
    expect(isListedForCustomers({ active: true, status: "approved" })).toBe(true);
    expect(isListedForCustomers({ active: true, status: "pending" })).toBe(false);
    expect(isListedForCustomers({ active: false, status: "approved" })).toBe(false);
    expect(isListedForCustomers({ active: false, status: "suspended" })).toBe(false);
  });
});
