import type { NextConfig } from "next";

/**
 * Configurazione Next.js di EDILCONTROL.
 *
 * `cacheComponents` / `partialPrefetching` sono volutamente disattivati: nella
 * modalità demo tutti i dati vivono nel browser (localStorage + IndexedDB) e le
 * pagine sono Client Components. Quando verrà introdotto Supabase con rendering
 * lato server si potrà valutare di riattivarli.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
