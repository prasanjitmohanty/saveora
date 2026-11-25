import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Enables `forbidden()` so console pages and actions can answer 403.
    authInterrupts: true,
  },
  async headers() {
    return [
      {
        source: "/editor/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
