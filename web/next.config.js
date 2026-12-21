/** @type {import('next').NextConfig} */
module.exports = {
  // The ArcGIS SDK ships modern ESM; let Next compile it.
  transpilePackages: ["@arcgis/core"],
  // Keep the demo build from failing on type nits; run `npx tsc --noEmit` locally to check types.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};
