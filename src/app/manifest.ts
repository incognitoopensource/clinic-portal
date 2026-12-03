import type { MetadataRoute } from "next";

/**
 * Installable shell metadata. There is deliberately no service worker: a
 * cached authenticated page could show stale clinical data, so the portal
 * always reads from the network.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Soul Care Clinic",
    short_name: "Soul Care",
    description:
      "Appointment, consultation, pharmacy, and lab coordination portal for Soul Care Clinic.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#eef7f6",
    theme_color: "#12456e",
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
