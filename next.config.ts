import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

/**
 * Content-Security-Policy (SECURITY_MODEL §4.8). Next.js App Router streams its payload with inline
 * <script> tags, so script-src needs 'unsafe-inline' unless every page is rendered with a nonce
 * (which would make every page dynamic). 'unsafe-eval' is added in development only (React Refresh).
 * Inline style attributes come from React (style={...}), hence style-src 'unsafe-inline'.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${supabaseUrl ? ` ${supabaseUrl}` : ""}${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  // tesseract.js spawns workers from its own package files; keep it out of the server bundle.
  serverExternalPackages: ["tesseract.js"],
  poweredByHeader: false,
  async headers() {
    // No-login action pages (SECURITY_MODEL §4.8): no referrer leaks of the token, never indexed or
    // cached. Listed after the global rule so their Referrer-Policy wins.
    const actionHeaders = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/:path*", headers: securityHeaders },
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
