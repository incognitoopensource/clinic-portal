import type { MetadataRoute } from "next";

/**
 * Installable shell metadata. There is deliberately no service worker: a
 * cached authenticated page could show stale clinical data, so the portal
 * always reads from the network.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Small Clinic Portal",
    short_name: "Clinic Portal",
    description:
      "Appointment, consultation, pharmacy, and lab coordination portal.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
