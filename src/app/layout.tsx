import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Hind_Siliguri, JetBrains_Mono } from "next/font/google";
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

export const metadata: Metadata = {
  title: "Dabaru (দাবারু) — ৬৪ ঘর, ৬৪ জেলা | Bangladesh Chess War",
  description:
    "Fast, zero-login 1+0 Bullet & 3+0 Blitz chess arena for Bangladesh's 64 districts. Every match moves your Zilla up the live leaderboard!",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#302E2B",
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
      <body className="bg-[#302E2B] text-white antialiased selection:bg-[#81B64C]/40 selection:text-white min-h-dvh overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
