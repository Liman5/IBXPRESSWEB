/** @type {import('next').NextConfig} */
import path from "node:path";

const nextConfig = {
  reactStrictMode: false,
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "@supabase/supabase-js",
      "firebase",
      "chart.js",
      "react-chartjs-2",
      "react-select",
      "country-flag-icons",
    ],
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      "@": path.resolve("./"),
      "firebase/auth": path.resolve("./app/lib/supabaseAuth.js"),
      "firebase/firestore": path.resolve("./app/lib/supabaseFirestore.js"),
      "firebase/app": path.resolve("./app/lib/supabaseClient.js"),
    };
    return config;
  },
};

export default nextConfig;
