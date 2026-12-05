/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: { unoptimized: true },
  // Terser (the default minifier in Next 13) corrupts a template literal in
  // node_modules/@radix-ui/react-progress, producing "missing ) after
  // argument list" during page-data collection. SWC minification avoids it.
  swcMinify: true,
  experimental: {
    serverComponentsExternalPackages: ['unpdf', 'mammoth', '@google/genai'],
  },
};

module.exports = nextConfig;
