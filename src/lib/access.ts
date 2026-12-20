import { createRemoteJWKSet, jwtVerify } from "jose";
// Auth is delegated to Cloudflare Access (Zero Trust): the app trusts a signed token from Cloudflare, never the network location.
//  * Strong (recommended): LIFEOS_CF_TEAM_DOMAIN (e.g. "myteam" or "myteam.cloudflareaccess.com") + LIFEOS_CF_AUD (the Application Audience tag).
//    Every request must carry a valid, signed Access token: signature, issuer, audience and expiry are all checked.
//  * LIFEOS_ADMIN_EMAIL (optional, recommended when one Access application covers several sites, as they then share an AUD tag):
//    the token's email must also equal this address. Setting it without the two above refuses everything.
//  * LIFEOS_FAIL_CLOSED=1: refuse every request unless the strong settings are present (so a missing setting can never leave the app open).
//  * LIFEOS_TUNNEL_ONLY=1 (the strictest): every request, the API, webhooks and feeds included, must carry a valid Access token, so the app
//    answers only what came through Cloudflare (the tunnel), never the host's own network, a LAN or a tailnet. Implies fail-closed.
//    Only /api/health (which reveals nothing) is exempt, for the container's own health check. Scripts, the Chrome extension and MCP
//    get through with a Cloudflare Access service token: list its Client ID in LIFEOS_CF_SERVICE_TOKEN_IDS (comma separated).
//  * Basic: LIFEOS_REQUIRE_CF_ACCESS=1 only checks that an Access identity header is present (fine if the origin is reachable only through the tunnel).
// These paths carry their own credentials (API token / secret in the URL / bot secret), or reveal nothing (health), so they can't present an Access identity.
export const SELF_AUTH = ["/api/v1", "/api/inbound", "/api/ical", "/api/telegram", "/api/health"];
const HEALTH = "/api/health";
export type AccessInput = { pathname: string; jwt?: string | null; emailHeader?: string | null };
export type AccessResult = { ok: true } | { ok: false; reason: string };

const sets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const keysFor = (url: string) => { let s = sets.get(url); if (!s) { s = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000 }); sets.set(url, s); } return s; };

export async function checkAccess(i: AccessInput, env: Record<string, string | undefined> = process.env): Promise<AccessResult> {
  const tunnelOnly = env.LIFEOS_TUNNEL_ONLY === "1";
  if (tunnelOnly ? i.pathname === HEALTH : SELF_AUTH.some((p) => i.pathname.startsWith(p))) return { ok: true };
  const host = (env.LIFEOS_CF_TEAM_DOMAIN ?? "").replace(/^https?:\/\//, "").replace(/\/$/, ""), aud = env.LIFEOS_CF_AUD ?? "";
  const team = host ? (host.includes(".") ? host : `${host}.cloudflareaccess.com`) : "", admin = (env.LIFEOS_ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (team && aud) {
    if (!i.jwt) return { ok: false, reason: "no token" };
    try {
      const { payload } = await jwtVerify(i.jwt, keysFor(env.LIFEOS_CF_CERTS_URL ?? `https://${team}/cdn-cgi/access/certs`), { issuer: `https://${team}`, audience: aud, algorithms: ["RS256"], requiredClaims: ["exp"] });
      const email = String(payload.email ?? "").trim().toLowerCase();
      // A service token (scripts, the extension, MCP) has no email; Cloudflare puts its Client ID in common_name.
      const services = (env.LIFEOS_CF_SERVICE_TOKEN_IDS ?? "").split(",").map((x) => x.trim()).filter(Boolean), cn = String(payload.common_name ?? "");
      // A listed service token may use only the paths that also check their own credentials (API token, secret) and MCP: never the web UI or its internal routes.
      if (!email && cn && services.includes(cn)) return (SELF_AUTH.some((p) => i.pathname.startsWith(p)) || i.pathname === "/mcp") ? { ok: true } : { ok: false, reason: "service token on a page" };
      if (!email && cn && (admin || tunnelOnly)) return { ok: false, reason: "service token not allowed" };
      if (admin && email !== admin) return { ok: false, reason: "wrong user" };
      return { ok: true };
    } catch { return { ok: false, reason: "invalid token" }; }
  }
  if (admin || tunnelOnly || env.LIFEOS_FAIL_CLOSED === "1") return { ok: false, reason: "access not configured" }; // fail closed
  if (env.LIFEOS_REQUIRE_CF_ACCESS === "1" && !i.emailHeader) return { ok: false, reason: "no identity header" };
  return { ok: true };
}

/** The signed-in person's email from the Cloudflare Access token, for display only. By the time a page renders, the middleware has already checked the token's signature. */
export function accessEmail(jwt?: string | null): string | null {
  if (!jwt) return null;
  try { const p = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")); return typeof p.email === "string" ? p.email : null; } catch { return null; }
}

/** The Cloudflare Access session behind this request (who, when it started, when it ends), for display only. Same trust as accessEmail. */
export function accessSession(jwt?: string | null): { email: string | null; issued: number | null; expires: number | null } | null {
  if (!jwt) return null;
  try {
    const p = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"));
    return { email: typeof p.email === "string" ? p.email : null, issued: typeof p.iat === "number" ? p.iat * 1000 : null, expires: typeof p.exp === "number" ? p.exp * 1000 : null };
  } catch { return null; }
}
