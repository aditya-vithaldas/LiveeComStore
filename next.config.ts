import type { NextConfig } from "next";

/**
 * Headers on every response. The page streams camera and microphone to
 * Gemini Live, so only this origin may use them; nothing may frame the site.
 * (A full script CSP needs nonces for Next's inline scripts; add it with
 * the production deployment.)
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // proxy.ts buffers request bodies; nothing legitimate is bigger than this.
    proxyClientMaxBodySize: "4mb",
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [{ source: "/sell", destination: "/scan/sell", permanent: false }];
  },
};

export default nextConfig;
