import { describe, it, expect, afterEach } from "vitest";
import { extractClientIp } from "@/lib/http";

afterEach(() => {
  delete process.env.TRUST_PROXY_HOPS;
});

describe("http — extractClientIp anti-spoofing", () => {
  it("ignores X-Forwarded-For when TRUST_PROXY_HOPS is 0", () => {
    process.env.TRUST_PROXY_HOPS = "0";
    const h = new Headers({ "x-forwarded-for": "1.2.3.4" });
    expect(extractClientIp(h)).toBe("local");
  });

  it("extracts right-most trusted hop when TRUST_PROXY_HOPS = 1", () => {
    process.env.TRUST_PROXY_HOPS = "1";
    const h = new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.45" });
    expect(extractClientIp(h)).toBe("203.0.113.45");
  });

  it("prefers cf-connecting-ip when behind Cloudflare proxy", () => {
    process.env.TRUST_PROXY_HOPS = "1";
    const h = new Headers({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" });
    expect(extractClientIp(h)).toBe("198.51.100.7");
  });
});
