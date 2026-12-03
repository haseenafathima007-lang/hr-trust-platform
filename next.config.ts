import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // tesseract.js spawns workers from its own package files; keep it out of the server bundle.
  serverExternalPackages: ["tesseract.js"],
  async headers() {
    // No-login action pages (SECURITY_MODEL §4.8): no referrer leaks of the token, never indexed or framed.
    const actionHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/a/:path*", headers: actionHeaders },
      { source: "/api/actions/:path*", headers: actionHeaders },
    ];
  },
  experimental: {
    // The proxy buffers request bodies; an import batch is up to 20 files of 10 MB (ING-1).
    proxyClientMaxBodySize: "210mb",
  },
};

export default nextConfig;
