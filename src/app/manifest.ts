import type { MetadataRoute } from "next";
import { brand } from "@/config/brand";

/** Manifest dell'app installabile: nome e icone seguono le variabili NEXT_PUBLIC_BRAND_* (docs/marchio.md). */
export default function manifest(): MetadataRoute.Manifest {
  const dir = brand.assetsDir;
  return {
    name: brand.name,
    short_name: brand.name.length > 14 ? brand.name.slice(0, 14).trim() : brand.name,
    description: brand.description,
    lang: "it",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#172638",
    theme_color: "#172638",
    icons: [
      { src: `${dir}/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${dir}/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${dir}/icon-512-maskable.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
