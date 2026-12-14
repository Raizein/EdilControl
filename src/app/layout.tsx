import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { brand } from "@/config/brand";
import { env } from "@/config/env";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false });

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: `${brand.description}${env.demoMode ? " Versione dimostrativa." : ""}`,
  applicationName: brand.name,
  // Favicon e icone del logo scelto (public/brand/<attuale|generico>/).
  icons: {
    icon: [
      { url: `${brand.assetsDir}/favicon.ico`, sizes: "any" },
      { url: `${brand.assetsDir}/icona-chiaro.svg`, type: "image/svg+xml" },
    ],
    apple: [{ url: `${brand.assetsDir}/apple-touch-icon.png`, sizes: "180x180" }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#172638",
  width: "device-width",
  initialScale: 1,
  // Contenuto a tutto schermo in modalità standalone (PWA/Capacitor): le safe area sono gestite in CSS.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
        {/* Su smartphone i messaggi compaiono sotto la testata fissa (56px + safe area). */}
        <Toaster position="top-right" closeButton mobileOffset={{ top: "calc(4rem + env(safe-area-inset-top))", left: 12, right: 12 }} />
      </body>
    </html>
  );
}
