import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // The leaderboard re-flies submitted runs on the same wasm the browser loads from /public.
  outputFileTracingIncludes: {
    "/api/runs": ["./public/sim/sim.wasm"],
  },
}

export default nextConfig
