import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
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

// When Cloudflare bindings (KV, R2, queues) are added, call
// initOpenNextCloudflareForDev() from "@opennextjs/cloudflare" here so
// `next dev` can use them. It starts workerd locally, so it is left out
// until there is a binding to emulate.
