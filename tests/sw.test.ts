import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Fake = { ok: boolean; redirected: boolean; status: number; body: string; clone(): Fake; text(): Promise<string> };
const res = (body = "x", o: Partial<Fake> = {}): Fake => ({ ok: true, redirected: false, status: 200, body, clone() { return res(body, o); }, text: async () => body, ...o });
const path = (k: unknown) => new URL(typeof k === "string" ? k : (k as { url: string }).url, "http://shop.test").pathname;

function boot(network: (url: string) => Promise<Fake>) {
  const listeners: Record<string, (e: unknown) => void> = {}; const store = new Map<string, Map<string, Fake>>();
  const caches = {
    keys: async () => [...store.keys()], delete: async (n: string) => store.delete(n),
    open: async (n: string) => { if (!store.has(n)) store.set(n, new Map()); const m = store.get(n)!; return { match: async (k: unknown) => m.get(path(k)), put: async (k: unknown, r: Fake) => void m.set(path(k), r) }; },
  };
  const self = { addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn), skipWaiting: () => {}, clients: { claim: async () => {} }, location: { origin: "http://shop.test" } };
  new Function("self", "caches", "fetch", "URL", "Response", readFileSync("public/sw.js", "utf8"))(self, caches, async (u: unknown) => network(path(u)), URL, class {});
  const cached = (cache: string, p: string) => store.get(cache)?.get(p);
  const fetchEvent = async (url: string, o: { method?: string; mode?: string } = {}) => {
    let out: Promise<Fake> | undefined; const request = { method: o.method ?? "GET", url, mode: o.mode ?? "cors" };
    listeners.fetch({ request, respondWith: (p: Promise<Fake>) => (out = p) }); return out ? await out : undefined;
  };
  const install = async () => { let w: Promise<unknown> = Promise.resolve(); listeners.install({ waitUntil: (p: Promise<unknown>) => (w = p) }); await w; };
  return { install, fetchEvent, cached, store };
}
const SHELL = `<html><script src="/_next/static/chunks/app.js"></script><link href="/_next/static/css/a.css"></html>`;
const online = async (p: string) => (p === "/pos-offline" ? res(SHELL) : p === "/offline" ? res("<h1>offline</h1>") : res("asset-" + p));
const down = async () => { throw new Error("network down"); };

describe("service worker", () => {
  it("pre-caches the two data-free shell pages and their scripts/styles", async () => {
    const sw = boot(online); await sw.install();
    expect(sw.cached("smartpos-pages-v1", "/pos-offline")).toBeTruthy(); expect(sw.cached("smartpos-pages-v1", "/offline")).toBeTruthy();
    expect(sw.cached("smartpos-static-v1", "/_next/static/chunks/app.js")).toBeTruthy(); expect(sw.cached("smartpos-static-v1", "/_next/static/css/a.css")).toBeTruthy();
  });
  it("never caches a redirect (a signed-out visitor would get the login page saved as the shell)", async () => {
    const sw = boot(async (p) => res("login page", { redirected: true, ok: true })); await sw.install();
    expect(sw.cached("smartpos-pages-v1", "/pos-offline")).toBeUndefined();
  });
  it("serves the offline checkout when a /pos navigation fails", async () => {
    const live = { up: true }; const sw = boot(async (p) => (live.up ? online(p) : down())); await sw.install(); live.up = false;
    expect((await sw.fetchEvent("http://shop.test/pos", { mode: "navigate" }))!.body).toBe(SHELL);
    expect((await sw.fetchEvent("http://shop.test/pos/anything", { mode: "navigate" }))!.body).toBe(SHELL);
  });
  it("serves the generic offline page for other screens that need the network", async () => {
    const live = { up: true }; const sw = boot(async (p) => (live.up ? online(p) : down())); await sw.install(); live.up = false;
    expect((await sw.fetchEvent("http://shop.test/inventory", { mode: "navigate" }))!.body).toBe("<h1>offline</h1>");
  });
  it("passes online navigations through and does not cache pages that contain business data", async () => {
    const sw = boot(online); await sw.install();
    const r = await sw.fetchEvent("http://shop.test/settings", { mode: "navigate" }); expect(r!.body).toBe("asset-/settings");
    expect(sw.cached("smartpos-pages-v1", "/settings")).toBeUndefined(); expect(sw.cached("smartpos-static-v1", "/settings")).toBeUndefined();
  });
  it("serves static assets from cache when offline (cache-first)", async () => {
    const live = { up: true }; const sw = boot(async (p) => (live.up ? online(p) : down()));
    await sw.fetchEvent("http://shop.test/_next/static/chunks/other.js"); live.up = false;
    expect((await sw.fetchEvent("http://shop.test/_next/static/chunks/other.js"))!.body).toBe("asset-/_next/static/chunks/other.js");
  });
  it("ignores writes, cross-origin requests, and data/API requests entirely", async () => {
    const sw = boot(online);
    expect(await sw.fetchEvent("http://shop.test/pos", { method: "POST", mode: "navigate" })).toBeUndefined();
    expect(await sw.fetchEvent("https://other.example/_next/static/x.js")).toBeUndefined();
    expect(await sw.fetchEvent("http://shop.test/api/anything")).toBeUndefined();
    expect(await sw.fetchEvent("http://shop.test/products?_rsc=abc")).toBeUndefined();
  });
});
