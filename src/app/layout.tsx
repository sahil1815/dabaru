import type { Metadata, Viewport } from "next";
import { Anek_Bangla } from "next/font/google";
import { DomainRedirectGuard } from "@/components/DomainRedirectGuard";
import "./globals.css";

// One variable family draws both Bangla and English, replacing four separate font downloads
const anek = Anek_Bangla({
  subsets: ["bengali", "latin"],
  variable: "--font-anek",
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
  themeColor: "#0C2A24",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={anek.variable}
    >
      <body className="bg-[#0C2A24] text-[#FBF3DF] antialiased selection:bg-[#F9B233] selection:text-[#06251C] min-h-dvh overflow-x-hidden">
        <DomainRedirectGuard>{children}</DomainRedirectGuard>
      </body>
    </html>
  );
}
