import { describe, expect, it } from "vitest";
import { resolveBusinessMediaType } from "@/lib/nexora/api";

describe("business media mime resolution", () => {
  it("accepts empty browser mime when the extension is valid", () => {
    expect(resolveBusinessMediaType({ type: "", name: "salle.jpg" })).toBe("image/jpeg");
    expect(resolveBusinessMediaType({ type: "", name: "visite.mp4" })).toBe("video/mp4");
  });

  it("normalizes jpg aliases", () => {
    expect(resolveBusinessMediaType({ type: "image/jpg", name: "photo.jpg" })).toBe("image/jpeg");
    expect(resolveBusinessMediaType({ type: "image/jfif", name: "plat.jfif" })).toBe("image/jpeg");
    expect(resolveBusinessMediaType({ type: "", name: "plat.jfif" })).toBe("image/jpeg");
  });

  it("rejects unsupported phone formats", () => {
    expect(resolveBusinessMediaType({ type: "image/heic", name: "IMG_001.HEIC" })).toBe("");
    expect(resolveBusinessMediaType({ type: "video/quicktime", name: "clip.mov" })).toBe("");
  });
});
