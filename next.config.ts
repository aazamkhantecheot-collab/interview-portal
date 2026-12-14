import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // googleapis is large and server-only; keep it out of the bundle.
  serverExternalPackages: ["googleapis"],
  // Let phones and laptops on the same Wi-Fi (IP or .local name) and the Cloudflare tunnel use the dev server.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local", "*.trycloudflare.com"],
};

export default nextConfig;
