import { describe, expect, it } from "vitest";
import { domainAllowed, evaluateAccessPolicy, getClientIp, ipAllowed } from "../src/lib/net-policy";

describe("ipAllowed", () => {
  it("allows everything when the list is empty", () => {
    expect(ipAllowed("1.2.3.4", "")).toBe(true);
    expect(ipAllowed("", "  ")).toBe(true);
  });
  it("matches exact IPs and CIDR ranges", () => {
    expect(ipAllowed("10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(ipAllowed("11.1.2.3", "10.0.0.0/8")).toBe(false);
    expect(ipAllowed("192.168.1.5", "192.168.1.5, 10.0.0.0/8")).toBe(true);
    expect(ipAllowed("192.168.1.6", "192.168.1.5")).toBe(false);
  });
  it("handles IPv4-mapped IPv6 and IPv6 exact entries", () => {
    expect(ipAllowed("::ffff:10.1.1.1", "10.0.0.0/8")).toBe(true);
    expect(ipAllowed("2001:db8::1", "2001:db8::1")).toBe(true);
  });
  it("fails closed for unknown or invalid client IPs when a list exists", () => {
    expect(ipAllowed("", "10.0.0.0/8")).toBe(false);
    expect(ipAllowed("not-an-ip", "10.0.0.0/8")).toBe(false);
  });
});

describe("domainAllowed", () => {
  it("is open when empty and strict otherwise", () => {
    expect(domainAllowed("a@x.com", "")).toBe(true);
    expect(domainAllowed("a@kleen.sa", "kleen.sa, @partner.sa")).toBe(true);
    expect(domainAllowed("a@partner.sa", "kleen.sa, @partner.sa")).toBe(true);
    expect(domainAllowed("a@evil.com", "kleen.sa")).toBe(false);
    expect(domainAllowed("a@sub.kleen.sa", "kleen.sa")).toBe(false);
  });
});

describe("getClientIp", () => {
  it("prefers the Netlify header, then x-forwarded-for", () => {
    expect(getClientIp(new Headers({ "x-nf-client-connection-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(getClientIp(new Headers({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" }))).toBe("2.2.2.2");
    expect(getClientIp(new Headers())).toBe("");
  });
});

describe("evaluateAccessPolicy", () => {
  const base = { email: "a@kleen.sa", ip: "10.0.0.1", projectAllowedIps: "", projectAllowedDomains: "" };
  it("allows when nothing is restricted", () => expect(evaluateAccessPolicy(base)).toBeNull());
  it("denies on domain", () => expect(evaluateAccessPolicy({ ...base, projectAllowedDomains: "other.com" })).toMatch(/domain/));
  it("denies when any of project/group/participant IP lists fails", () => {
    expect(evaluateAccessPolicy({ ...base, projectAllowedIps: "10.0.0.0/8" })).toBeNull();
    expect(evaluateAccessPolicy({ ...base, groupAllowedIps: "172.16.0.0/12" })).toMatch(/IP/);
    expect(evaluateAccessPolicy({ ...base, participantAllowedIps: "172.16.0.1" })).toMatch(/IP/);
  });
});
