/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      {
        source: '/audio/:path*',
        destination:
          'https://raw.githubusercontent.com/jassonmouragt-prog/45devocionais/audio-assets/public/audio/:path*',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/',
        destination: '/index.html',
      },
    ];
  },
};

export default nextConfig;
