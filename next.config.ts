import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is per-user and behind login; caching/offline is handled by our own service worker + Dexie (Phase 6),
  // so the scaffold's cacheComponents/partialPrefetching defaults are intentionally off.
  poweredByHeader: false,
  async headers() { return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] }]; },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
