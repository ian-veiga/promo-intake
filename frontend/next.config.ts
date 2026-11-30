import type { NextConfig } from "next";

// Local dev without `vercel dev` (it needs symlink rights on Windows): proxy the
// FastAPI service, run separately with uvicorn. In production, vercel.json routes /svc/api.
const DEV_BACKEND_URL = process.env.DEV_BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];
    return [{ source: "/svc/api/:path*", destination: `${DEV_BACKEND_URL}/svc/api/:path*` }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // Monorepo (Vercel Services): resolve modules from frontend/ only.
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
