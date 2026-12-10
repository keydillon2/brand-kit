import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Mac app ships this server beside the window so PDF reading stays on the machine.
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  ...(process.env.BRAND_KIT_DESKTOP === "1" ? { devIndicators: false as const } : {}),
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  experimental: {
    // Brand Kit accepts large local PDFs. The default 10 MB clone truncates them.
    proxyClientMaxBodySize: "300mb",
  },
  outputFileTracingIncludes: {
    "/api/brand-kit": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      "./node_modules/pdfjs-dist/package.json",
    ],
  },
  // Image tooling is unused. Leaving its native binaries out keeps one Mac
  // download working on both Apple silicon and Intel.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/sharp/**",
      "./node_modules/@img/**",
      "./node_modules/next/dist/compiled/@img/**",
    ],
  },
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
