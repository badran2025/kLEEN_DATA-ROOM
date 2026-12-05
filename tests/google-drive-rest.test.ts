import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { driveDownloadRange, getDriveAuth } from "../src/lib/google-drive-rest";

afterEach(() => vi.unstubAllGlobals());

describe("google drive rest", () => {
  it("signs a service-account JWT once and reuses the access token", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
    const creds = JSON.stringify({ client_email: "svc@test.iam.gserviceaccount.com", private_key: await exportPKCS8(privateKey) });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const assertion = new URLSearchParams(String(init.body)).get("assertion")!;
      const { payload } = await jwtVerify(assertion, publicKey);
      expect(payload.iss).toBe("svc@test.iam.gserviceaccount.com");
      expect(payload.scope).toBe("https://www.googleapis.com/auth/drive.readonly");
      return new Response(JSON.stringify({ access_token: "tok-1", expires_in: 3600 }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const project = { driveAuthMode: "service_account", driveServiceAccountJson: creds, driveOAuthTokensJson: "", driveApiKey: "" };
    expect(await getDriveAuth(project)).toEqual({ kind: "bearer", token: "tok-1" });
    expect(await getDriveAuth(project)).toEqual({ kind: "bearer", token: "tok-1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends a Range header and trims a full-body reply", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>).Range).toBe("bytes=2-4");
      return new Response(new Uint8Array([0, 1, 2, 3, 4, 5]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const buf = await driveDownloadRange({ kind: "key", key: "k" }, "f", 2, 4);
    expect([...buf]).toEqual([2, 3, 4]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("key=k");
  });
});
