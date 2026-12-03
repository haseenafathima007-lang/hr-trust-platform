import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // tesseract.js spawns workers from its own package files; keep it out of the server bundle.
  serverExternalPackages: ["tesseract.js"],
  experimental: {
    // The proxy buffers request bodies; an import batch is up to 20 files of 10 MB (ING-1).
    proxyClientMaxBodySize: "210mb",
  },
};

export default nextConfig;
