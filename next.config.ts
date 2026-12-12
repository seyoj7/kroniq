import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@meshsdk/core"],
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
