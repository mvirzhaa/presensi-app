/** @type {import('next').NextConfig} */
const nextConfig = {
  // basePath diperlukan agar app berjalan di subpath /presensi
  // Contoh: https://u-talent.uika-bogor.ac.id/presensi
  basePath: '/presensi',
  assetPrefix: '/presensi/',
  experimental: {
    serverComponentsExternalPackages: ['sharp', 'nodemailer'],
    // menyalakan instrumentation.js (pekerja pengingat email)
    instrumentationHook: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

module.exports = nextConfig;
