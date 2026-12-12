import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [{ source: "/sell", destination: "/scan/sell", permanent: false }];
  },
};

export default nextConfig;
