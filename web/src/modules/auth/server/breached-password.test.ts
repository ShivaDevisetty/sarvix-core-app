import { afterEach, describe, expect, it, vi } from "vitest";
import { isBreachedPassword } from "./breached-password";

// SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
const RANGE = "1E4C9B93F3F0682250B6CF8331B7EE68FD8:9545824\r\n0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n";

describe("isBreachedPassword", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends only the hash prefix and detects a breached password", async () => {
    const fetchMock = vi.fn(async () => new Response(RANGE));
    vi.stubGlobal("fetch", fetchMock);
    expect(await isBreachedPassword("password")).toBe(true);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe("https://api.pwnedpasswords.com/range/5BAA6");
  });

  it("returns false for a password not in the range", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(RANGE)));
    expect(await isBreachedPassword("a long unique phrase 123")).toBe(false);
  });

  it("ignores padding entries with a zero count", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:0\r\n")));
    expect(await isBreachedPassword("password")).toBe(false);
  });

  it("returns undefined when the service is unreachable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    expect(await isBreachedPassword("password")).toBeUndefined();
  });
});
