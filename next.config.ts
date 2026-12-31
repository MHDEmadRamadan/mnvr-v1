import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Fixed at build time, so logs and error reports say which version and which environment they come from.
  env: {
    APP_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
    APP_ENVIRONMENT: process.env.VERCEL_ENV ?? "local",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
