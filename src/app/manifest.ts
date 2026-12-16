import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SMART POS", short_name: "SMART POS", description: "Point of sale and business management", start_url: "/pos", scope: "/", display: "standalone", orientation: "any",
    background_color: "#f1f4f8", theme_color: "#1f3fae",
    icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }],
  };
}
