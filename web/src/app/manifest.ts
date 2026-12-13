import type { MetadataRoute } from "next";

/** Lets the web app be installed; with the service worker it opens offline (docs/adr/0006). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sarvix Core",
    short_name: "Sarvix",
    description: "Your personal finances, plans, records and goals in one private place.",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#FFFFFF",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
