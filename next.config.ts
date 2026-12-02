import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  typedRoutes: true,
  devIndicators: false,
  onDemandEntries: {
    // Keep recently visited dev route chunks buffered across sidebar navigation.
    maxInactiveAge: 10 * 60 * 1000,
    pagesBufferLength: 16,
  },
  webpack: (config, { dev }) => {
    if (dev) {
      // Avoid stale/corrupted disk cache .pack files inside OneDrive-synced .next-dev.
      config.cache = { type: "memory" };
    }
    return config;
  },
};

export default nextConfig;
