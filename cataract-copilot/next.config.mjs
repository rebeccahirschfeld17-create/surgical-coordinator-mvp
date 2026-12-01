/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: false,
  serverExternalPackages: ["@prisma/client"],
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};
export default nextConfig;
