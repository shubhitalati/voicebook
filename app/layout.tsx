import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-jb", weight: ["500"] });

export const metadata: Metadata = {
  title: "VoiceBook",
  description: "Prototype voice agent that books train, bus and flight tickets (mock data).",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#002e6e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${mono.variable} font-sans antialiased`}>{children}</body>
    </html>
  );
}
