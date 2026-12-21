import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireAccess } from "../src/access.js";
import { handleRequest } from "../src/index.js";
import type { Env } from "../src/types.js";

const URL_STATS = "https://telemetry.aurorasilicon.org/v1/admin/stats";
const algorithm = {
  name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
};
const base64Url = (data: string | ArrayBuffer) =>
  Buffer.from(data as string).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let ours: CryptoKeyPair;
let theirs: CryptoKeyPair;
let env: Env;
let team = 0;
let certs: ReturnType<typeof vi.fn>;
const now = Math.floor(Date.now() / 1000);

beforeAll(async () => {
  ours = (await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])) as CryptoKeyPair;
  theirs = (await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])) as CryptoKeyPair;
});
beforeEach(async () => {
  // A new team per test, so the key cache starts empty.
  const domain = `team${(team += 1)}.cloudflareaccess.com`;
  const row = (dim: string, value: string, n: number) => ({ dim, value, n, since: "2026-12-21" });
  const REPORTS_DB = {
    prepare: () => ({ bind: () => ({}) }),
    batch: async () => [
      { results: [row("outcome", "completed", 1), row("completed.model", "Mac14,8", 1),
        row("completed.system", "M2 Ultra|arch|minimal", 1), row("completed.seconds", "300", 1),
        row("failed.system", "M1|fedora|gnome", 2)] },
      { results: [row("outcome", "completed", 1)] },
    ],
  } as unknown as D1Database;
  env = { REPORTS_DB, ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: "our-app", EXPORT_TOKEN: "x".repeat(32) } as Env;
  const jwk = await crypto.subtle.exportKey("jwk", ours.publicKey);
  certs = vi.fn(async (_url: string) => Response.json({ keys: [{ ...jwk, kid: "k1" }] }));
  vi.stubGlobal("fetch", certs);
});
afterEach(() => vi.unstubAllGlobals());

async function token(claims: object = {}, header: object = {}, pair = ours) {
  const signed = [
    { alg: "RS256", kid: "k1", ...header },
    { iss: `https://${env.ACCESS_TEAM_DOMAIN}`, aud: ["our-app"], exp: now + 600, nbf: now - 5, ...claims },
  ].map((part) => base64Url(JSON.stringify(part))).join(".");
  const signature = await crypto.subtle.sign(algorithm.name, pair.privateKey, new TextEncoder().encode(signed));
  return `${signed}.${base64Url(signature)}`;
}
const get = (headers: Record<string, string> = {}) => handleRequest(new Request(URL_STATS, { headers }), env);
const signedIn = async (...args: Parameters<typeof token>) =>
  get({ "Cf-Access-Jwt-Assertion": await token(...args) });

describe("developer live totals", () => {
  it("shows small groups to a signed-in developer, uncached", async () => {
    const res = await signedIn();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(certs).toHaveBeenCalledWith(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    expect(await res.json()).toMatchObject({
      installs: 1, success_rate: 1, median_minutes: 5, by_model: [{ value: "Mac14,8", count: 1 }],
      details: { "failed.system": [{ value: "M1|fedora|gnome", count: 2 }] },
    });
    // A plain string audience is valid too, and the keys are fetched once.
    expect((await signedIn({ aud: "our-app" })).status).toBe(200);
    expect(certs).toHaveBeenCalledTimes(1);
  });

  it("refuses everyone else", async () => {
    expect((await get()).status).toBe(401);
    expect((await get({ Authorization: `Bearer ${env.EXPORT_TOKEN}` })).status).toBe(401);
    for (const bad of ["x", "a.b.c", "..", `${btoa("null")}.${btoa("null")}.AAAA`]) {
      expect((await get({ "Cf-Access-Jwt-Assertion": bad })).status, bad).toBe(401);
    }
    const refused: Array<[string, Parameters<typeof token>]> = [
      ["other application", [{ aud: ["another-app"] }]],
      ["no audience", [{ aud: undefined }]],
      ["other team", [{ iss: "https://evil.cloudflareaccess.com" }]],
      ["expired", [{ exp: now - 1 }]],
      ["no expiry", [{ exp: undefined }]],
      ["not valid yet", [{ nbf: now + 600 }]],
      ["unsigned", [{}, { alg: "none" }]],
      ["shared-secret algorithm", [{}, { alg: "HS256" }]],
      ["unknown key", [{}, { kid: "k2" }]],
      ["someone else's signature", [{}, {}, theirs]],
    ];
    for (const [name, args] of refused) expect((await signedIn(...args)).status, name).toBe(401);
    const parts = (await token()).split(".");
    parts[1] = base64Url(JSON.stringify({
      iss: `https://${env.ACCESS_TEAM_DOMAIN}`, aud: ["our-app"], exp: now + 99999 }));
    expect((await get({ "Cf-Access-Jwt-Assertion": parts.join(".") })).status).toBe(401);
  });

  it("stays closed while Access isn't configured or its keys can't be read", async () => {
    certs.mockImplementation(async () => new Response("no", { status: 500 }));
    expect((await signedIn()).status).toBe(503);
    const valid = await token();
    for (const missing of ["ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] as const) {
      const res = await handleRequest(
        new Request(URL_STATS, { headers: { "Cf-Access-Jwt-Assertion": valid } }), { ...env, [missing]: "" });
      expect(res.status, missing).toBe(503);
    }
  });

  it("finds a rotated key without a fetch for every unknown one", async () => {
    const attempt = async (kid: string, at: number) => requireAccess(
      new Request(URL_STATS, { headers: { "Cf-Access-Jwt-Assertion": await token({ exp: now + 9999 }, { kid }) } }),
      env, at * 1000).then(() => "ok", (error) => error.status);
    expect(await attempt("k1", now)).toBe("ok");
    expect(await attempt("k9", now + 5)).toBe(401);
    expect(await attempt("k8", now + 10)).toBe(401);
    expect(certs).toHaveBeenCalledTimes(1);
    const jwk = await crypto.subtle.exportKey("jwk", ours.publicKey);
    certs.mockImplementation(async () => Response.json({ keys: [{ ...jwk, kid: "k9" }] }));
    expect(await attempt("k9", now + 70)).toBe("ok");
    expect(certs).toHaveBeenCalledTimes(2);
  });
});
