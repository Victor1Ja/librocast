import type { NextConfig } from "next";

const securityHeaders = [
  // Keeps the library's delete and generate buttons from being clickjacked inside a frame.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Audio URLs carry a per-device token; it must not leak to other sites through Referer.
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // Uploads go through a route handler; server actions only carry small forms.
  serverExternalPackages: ["pg-boss"],
  poweredByHeader: false,
  headers: () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;
