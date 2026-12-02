import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Uploads go through a route handler; server actions only carry small forms.
  serverExternalPackages: ["pg-boss"],
};

export default nextConfig;
