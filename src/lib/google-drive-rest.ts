/**
 * Minimal Google Drive v3 REST client.
 *
 * Replaces the `googleapis` package (≈116 MB, ~0.5–3 s to load on a cold
 * serverless start) with plain `fetch` calls. Access tokens are cached in
 * memory until shortly before they expire, so a warm instance never asks
 * Google for a new token per request.
 */
import { SignJWT, importPKCS8 } from "jose";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3";

export interface DriveProjectAuth {
  driveAuthMode: string;
  driveServiceAccountJson: string;
  driveOAuthTokensJson: string;
  driveApiKey: string;
}

type Auth = { kind: "bearer"; token: string } | { kind: "key"; key: string };

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function cached(key: string): string | null {
  const hit = tokenCache.get(key);
  return hit && hit.expiresAt - 60_000 > Date.now() ? hit.token : null;
}

async function postToken(body: URLSearchParams): Promise<{ access_token: string; expires_in?: number }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(8_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(`Google sign-in failed: ${json.error_description || json.error || res.status}`);
  }
  return { access_token: json.access_token, expires_in: json.expires_in };
}

async function serviceAccountToken(raw: string): Promise<string> {
  const creds = JSON.parse(raw) as { client_email: string; private_key: string };
  const key = `sa:${creds.client_email}`;
  const hit = cached(key);
  if (hit) return hit;
  const pk = await importPKCS8(creds.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: DRIVE_SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(creds.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(pk);
  const tok = await postToken(
    new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  );
  tokenCache.set(key, { token: tok.access_token, expiresAt: Date.now() + (tok.expires_in || 3600) * 1000 });
  return tok.access_token;
}

async function oauthToken(raw: string): Promise<string> {
  const stored = JSON.parse(raw) as { access_token?: string; refresh_token?: string; expiry_date?: number };
  if (stored.access_token && stored.expiry_date && stored.expiry_date - 60_000 > Date.now()) return stored.access_token;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!stored.refresh_token || !clientId || !clientSecret) {
    if (stored.access_token) return stored.access_token;
    throw new Error("Google Drive OAuth connection has expired. Reconnect Google Drive in Settings.");
  }
  const key = `oauth:${stored.refresh_token.slice(-16)}`;
  const hit = cached(key);
  if (hit) return hit;
  const tok = await postToken(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: stored.refresh_token,
      client_id: clientId,
      client_secret: clientSecret,
    })
  );
  tokenCache.set(key, { token: tok.access_token, expiresAt: Date.now() + (tok.expires_in || 3600) * 1000 });
  return tok.access_token;
}

/** Resolves credentials for the project, or null when none are configured. */
export async function getDriveAuth(project: DriveProjectAuth): Promise<Auth | null> {
  const mode = project.driveAuthMode;
  if (mode === "service_account") {
    const raw = project.driveServiceAccountJson || process.env.GOOGLE_SERVICE_ACCOUNT_JSON || "";
    return raw ? { kind: "bearer", token: await serviceAccountToken(raw) } : null;
  }
  if (mode === "oauth") {
    return project.driveOAuthTokensJson ? { kind: "bearer", token: await oauthToken(project.driveOAuthTokensJson) } : null;
  }
  if (mode === "api_key") {
    const key = project.driveApiKey || process.env.GOOGLE_API_KEY || "";
    return key ? { kind: "key", key } : null;
  }
  return null;
}

function buildUrl(path: string, params: Record<string, string | number | boolean | undefined>, auth: Auth): string {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  if (auth.kind === "key") url.searchParams.set("key", auth.key);
  return url.toString();
}

function authHeaders(auth: Auth): Record<string, string> {
  return auth.kind === "bearer" ? { Authorization: `Bearer ${auth.token}` } : {};
}

async function driveError(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return new Error(`Google Drive error ${res.status}: ${body?.error?.message || res.statusText}`);
}

export async function driveJson<T>(
  auth: Auth,
  path: string,
  params: Record<string, string | number | boolean | undefined>
): Promise<T> {
  const res = await fetch(buildUrl(path, params, auth), { headers: authHeaders(auth), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw await driveError(res);
  return (await res.json()) as T;
}

/** Downloads bytes [start, end] (inclusive) of a binary Drive file. */
export async function driveDownloadRange(
  auth: Auth,
  fileId: string,
  start: number,
  end: number,
  signal?: AbortSignal
): Promise<Buffer> {
  const res = await fetch(
    buildUrl(`/files/${encodeURIComponent(fileId)}`, { alt: "media", supportsAllDrives: true }, auth),
    { headers: { ...authHeaders(auth), Range: `bytes=${start}-${end}` }, signal }
  );
  if (!res.ok) throw await driveError(res);
  const buf = Buffer.from(await res.arrayBuffer());
  // A server that ignores Range returns the whole file with 200.
  return res.status === 200 && buf.length > end - start + 1 ? buf.subarray(start, end + 1) : buf;
}

/** Streams a binary Drive file from byte `start` to the end. */
export async function driveDownloadStream(
  auth: Auth,
  fileId: string,
  start: number,
  signal?: AbortSignal
): Promise<AsyncIterable<Uint8Array>> {
  const headers: Record<string, string> = { ...authHeaders(auth) };
  if (start > 0) headers.Range = `bytes=${start}-`;
  const res = await fetch(buildUrl(`/files/${encodeURIComponent(fileId)}`, { alt: "media", supportsAllDrives: true }, auth), {
    headers,
    signal,
  });
  if (!res.ok) throw await driveError(res);
  if (!res.body) throw new Error("Google Drive returned an empty response.");
  if (start > 0 && res.status === 200) throw new Error("Google Drive ignored the resume position.");
  return res.body as unknown as AsyncIterable<Uint8Array>;
}

/** Exports a Google Docs/Sheets/Slides file to another format (e.g. PDF). */
export async function driveExport(auth: Auth, fileId: string, mimeType: string, signal?: AbortSignal): Promise<Buffer> {
  const res = await fetch(buildUrl(`/files/${encodeURIComponent(fileId)}/export`, { mimeType }, auth), {
    headers: authHeaders(auth),
    signal,
  });
  if (!res.ok) throw await driveError(res);
  return Buffer.from(await res.arrayBuffer());
}

/** OAuth consent URL for connecting a user's Drive. */
export function oauthConsentUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("scope", DRIVE_SCOPE);
  url.searchParams.set("state", state);
  return url.toString();
}

/** Exchanges an OAuth code for tokens (same JSON shape googleapis stored). */
export async function oauthExchangeCode(code: string, clientId: string, clientSecret: string, redirectUri: string) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    }),
  });
  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.error_description || json.error || res.status));
  const expiresIn = Number(json.expires_in || 3600);
  return { ...json, expiry_date: Date.now() + expiresIn * 1000 };
}
