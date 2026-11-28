import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["googleapis", "node:sqlite", "pg", "@netlify/database", "nodemailer"],
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push("node:sqlite", "pg-native");
    }
    return config;
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
