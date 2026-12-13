import { describe, expect, it } from "vitest";
import { clientIpHeaders } from "./client-ip";

describe("clientIpHeaders", () => {
  it("trusts only the host's own header in production", () => {
    expect(clientIpHeaders({ APP_ENV: "production" })).toEqual(["cf-connecting-ip"]);
    expect(clientIpHeaders({ APP_ENV: "production", VERCEL: "1" })).toEqual(["x-vercel-forwarded-for"]);
  });

  it("uses x-forwarded-for for local runs and tests", () => {
    expect(clientIpHeaders({})).toEqual(["x-forwarded-for"]);
  });
});
