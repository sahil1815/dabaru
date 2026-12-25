import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Hind_Siliguri, JetBrains_Mono } from "next/font/google";
import { DomainRedirectGuard } from "@/components/DomainRedirectGuard";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const hindSiliguri = Hind_Siliguri({
  subsets: ["bengali", "latin"],
  variable: "--font-bangla",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["500", "600", "700"],
  display: "swap",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://dabaru.xyz";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা | Bangladesh Chess War",
  description:
    "Fast, zero-login 1+0 Bullet, 3+0 / 5+0 Blitz & 10+0 Rapid chess arena for Bangladesh's 64 districts. Every match moves your Zilla up the live leaderboard!",
  openGraph: {
    title: "Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা | Bangladesh Chess War",
    description:
      "Fast, zero-login 1+0 Bullet, 3+0 / 5+0 Blitz & 10+0 Rapid chess arena for Bangladesh's 64 districts. Defend your Zilla on the live leaderboard!",
    url: "/",
    siteName: "Dabaru (দাবারু)",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা | Bangladesh 64-District Chess War",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা | Bangladesh Chess War",
    description:
      "Fast, zero-login 1+0 Bullet, 3+0 / 5+0 Blitz & 10+0 Rapid chess arena for Bangladesh's 64 districts. Defend your Zilla!",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#111215",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${jakarta.variable} ${hindSiliguri.variable} ${jetbrains.variable}`}
    >
      <body className="bg-[#111215] text-[#F5F6F8] antialiased selection:bg-[#22C55E]/30 selection:text-white min-h-dvh overflow-x-hidden">
        <DomainRedirectGuard>{children}</DomainRedirectGuard>
      </body>
    </html>
  );
}
