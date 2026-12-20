import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Set NEXT_DIST_DIR (e.g. ".next-preview") to build into a separate folder, so a test build
  // does not overwrite the files a running `next start` server is serving.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  reactStrictMode: true,
  serverExternalPackages: ["pdf-parse"],
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
