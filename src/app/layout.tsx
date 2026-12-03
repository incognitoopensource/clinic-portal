import type { Metadata, Viewport } from "next";
import {
  Archivo,
  Instrument_Sans,
  Instrument_Serif,
} from "next/font/google";
import "./globals.css";

// Three roles: a sturdy grotesque for the wordmark and headings, a quiet
// humanist face for clinical copy, and a serif italic reserved for the
// clinic's tagline.
const display = Archivo({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-archivo",
  display: "swap",
});

const sans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const accent = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Soul Care Clinic — Appointment & Care Portal",
  description:
    "Appointment, consultation, pharmacy, and lab coordination portal for Soul Care Clinic.",
  applicationName: "Soul Care Clinic",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      {
        url: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "Soul Care",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light",
  themeColor: "#12456e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${sans.variable} ${accent.variable}`}
    >
      <body className="min-h-screen bg-mint text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
