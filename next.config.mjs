/** @type {import('next').NextConfig} */

const nextConfig = {
  reactStrictMode: false,
  outputFileTracingIncludes: {
    "/api/banners/studio": ["./node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf"],
  },
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "chart.js",
      "react-chartjs-2",
      "react-select",
      "country-flag-icons",
    ],
  },
};

export default nextConfig;
