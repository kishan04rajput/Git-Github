import type { Metadata, Viewport } from "next";
import { Anybody, Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";

const anybody = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-anybody" });
// Next.js has no metrics for the Atkinson fonts, so it cannot adjust their fallbacks.
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-atkinson",
  adjustFontFallback: false,
});
const atkinsonMono = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  variable: "--font-atkinson-mono",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: { default: "gitTimeline: learn Git by splitting time", template: "%s | gitTimeline" },
  description:
    "Type real Git commands and watch them bend a living timeline. Fifteen short chapters, from your first commit to a pull request from your own fork.",
};

export const viewport: Viewport = { themeColor: "#0a3a32" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${anybody.variable} ${atkinson.variable} ${atkinsonMono.variable} antialiased`}
    >
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
