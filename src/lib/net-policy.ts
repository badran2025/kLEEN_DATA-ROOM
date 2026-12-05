import net from "node:net";

/* ------------------------------------------------------------------ */
/* Client IP                                                           */
/* ------------------------------------------------------------------ */

/** Best-effort client IP behind Netlify / proxies. */
export function getClientIp(headers: Headers): string {
  const nf = headers.get("x-nf-client-connection-ip");
  if (nf) return nf.trim();
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return (headers.get("x-real-ip") || "").trim();
}

function ipv4ToInt(ip: string): number | null {
  const p = ip.split(".");
  if (p.length !== 4) return null;
  let n = 0;
  for (const part of p) {
    const v = Number(part);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function normalizeIp(ip: string): string {
  const v = ip.trim();
  return v.startsWith("::ffff:") ? v.slice(7) : v;
}

/** Empty list = no restriction. Supports exact IPs (v4/v6) and IPv4 CIDR. */
export function ipAllowed(ip: string, list: string | null | undefined): boolean {
  const entries = splitList(list);
  if (entries.length === 0) return true;
  const client = normalizeIp(ip);
  if (!client || !net.isIP(client)) return false;
  for (const raw of entries) {
    const entry = normalizeIp(raw);
    if (entry.includes("/")) {
      const [base, bitsStr] = entry.split("/");
      const bits = Number(bitsStr);
      const a = ipv4ToInt(client);
      const b = ipv4ToInt(base);
      if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if (((a & mask) >>> 0) === ((b & mask) >>> 0)) return true;
    } else if (entry.toLowerCase() === client.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function splitList(list: string | null | undefined): string[] {
  return String(list || "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Empty list = no restriction. Entries may be "kleen.sa" or "@kleen.sa". */
export function domainAllowed(email: string, list: string | null | undefined): boolean {
  const entries = splitList(list).map((d) => d.replace(/^@/, "").toLowerCase());
  if (entries.length === 0) return true;
  const domain = email.split("@")[1]?.toLowerCase() || "";
  return entries.includes(domain);
}

/* ------------------------------------------------------------------ */
/* Access policy                                                       */
/* ------------------------------------------------------------------ */

export interface PolicyInput {
  email: string;
  ip: string;
  projectAllowedIps: string;
  projectAllowedDomains: string;
  groupAllowedIps?: string;
  participantAllowedIps?: string;
}

/** Returns an error message when access is denied, otherwise null. */
export function evaluateAccessPolicy(p: PolicyInput): string | null {
  if (!domainAllowed(p.email, p.projectAllowedDomains)) {
    return "Your email domain is not allowed to access this Data Room.";
  }
  if (
    !ipAllowed(p.ip, p.projectAllowedIps) ||
    !ipAllowed(p.ip, p.groupAllowedIps) ||
    !ipAllowed(p.ip, p.participantAllowedIps)
  ) {
    return "Access from your network location (IP address) is not permitted.";
  }
  return null;
}

