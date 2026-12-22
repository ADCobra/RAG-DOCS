import type { NextConfig } from "next";

const backend = process.env.BACKEND_URL || "http://localhost:5000";

const nextConfig: NextConfig = {
  // Required by frontend/Dockerfile, which copies .next/standalone.
  output: "standalone",
  // The browser only ever talks to this site, which passes API calls on. That
  // keeps the login cookie first-party; Safari blocks it otherwise.
  rewrites: async () => [
    { source: "/api/:path*", destination: `${backend}/api/:path*` },
  ],
  // pdf.js uses features that only the newest browsers have, and without them it
  // draws embedded fonts wrongly. Its legacy build includes replacements.
  turbopack: {
    resolveAlias: {
      "pdfjs-dist": "pdfjs-dist/legacy/build/pdf.mjs",
      "pdfjs-dist/web/pdf_viewer.mjs": "pdfjs-dist/legacy/web/pdf_viewer.mjs",
    },
  },
  // Indexing a large PDF can take longer than the default 30 seconds.
  // Two 10 MB files also exceed the default 10 MB request limit.
  experimental: { proxyTimeout: 190_000, proxyClientMaxBodySize: "25mb" },
};

export default nextConfig;
