import type { NextConfig } from "next";
import path from "path";

// Static HTML export for Cloudflare Pages (`next build` -> ./out).
// Static export does not support headers(), redirects(), middleware, ISR,
// Server Actions or the default image optimizer. Equivalents live in:
//   public/_headers    (security headers)
//   public/_redirects  (301s)
// The Vercel config is kept at _cloudflare_disabled/next.config.vercel.ts.
const nextConfig: NextConfig = {
  output: "export",
  outputFileTracingRoot: path.join(__dirname),
  turbopack: {
    root: path.join(__dirname),
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    // No image optimization server on Cloudflare Pages: serve images as-is.
    unoptimized: true,
  },
};

export default nextConfig;
