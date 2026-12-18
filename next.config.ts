import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Use standalone output for Docker/Kubernetes; keep native output on Vercel Serverless.
  ...(process.env.VERCEL ? {} : { output: "standalone" as const }),
  serverExternalPackages: ["prom-client", "imapflow", "pg", "@prisma/adapter-pg"],
  outputFileTracingIncludes: {
    "/**": ["./archive-share/**/*"],
  },
  async rewrites() {
    return [
      { source: "/metrics", destination: "/api/metrics" },
    ];
  },
};

export default nextConfig;
