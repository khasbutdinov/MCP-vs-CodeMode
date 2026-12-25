import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/sandbox": ["./src/lib/sandbox/worker.cjs", "./sandbox-worker.cjs"],
    "/api/benchmark": ["./src/lib/sandbox/worker.cjs", "./sandbox-worker.cjs"],
  },
};

export default nextConfig;
