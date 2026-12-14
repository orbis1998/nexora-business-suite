import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resetSessionOnce } from "../../services/nexora-openwa-service/src/session-reset.ts";

describe("resetSessionOnce", () => {
  it("wipes once per token and keeps the folder", async () => {
    const dir = await mkdtemp(join(tmpdir(), "owa-"));
    await writeFile(join(dir, "session.db"), "x");
    expect(await resetSessionOnce(dir, undefined)).toBe("skipped");
    expect(await readdir(dir)).toContain("session.db");
    expect(await resetSessionOnce(dir, "2026-12-14")).toBe("reset");
    expect(await readdir(dir)).toEqual([".nexora-reset-token"]);
    await writeFile(join(dir, "new.db"), "y");
    expect(await resetSessionOnce(dir, "2026-12-14")).toBe("skipped");
    expect(await readdir(dir)).toContain("new.db");
    expect(await resetSessionOnce(dir, "next")).toBe("reset");
  });
});
