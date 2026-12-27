const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
if (basePath && !/^\/[a-z0-9-]+$/.test(basePath)) throw Error("Invalid site path");

/** @type {import('next').NextConfig} */
export default {
  output: "export",
  basePath,
  trailingSlash: true,
  devIndicators: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false, cpus: 2 },
};
