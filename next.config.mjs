/** @type {import('next').NextConfig} */

const nextConfig = {
  reactStrictMode: false,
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
