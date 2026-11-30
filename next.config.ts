import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // AVIF first, then WebP, for any optimised image.
    formats: ["image/avif", "image/webp"],
    // Uploads and the marketing images are served by this site (/api/media/...), so no remote host is needed.
    // The production host is listed in case an absolute URL to our own media is ever stored.
    remotePatterns: [{ protocol: "https", hostname: "bailamos-waldcafe.de", pathname: "/api/media/**" }],
  },
};

export default nextConfig;
