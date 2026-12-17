import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { ThemeProvider } from "@/components/theme-provider";
import { APP_DISPLAY_NAME } from "@/lib/constants";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  // Mono is only used for IDs/emails, so don't preload it on every page.
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL("https://financelender.vercel.app"),
  title: {
    default: "GS Finance – Lending & Daily Collection App",
    template: "%s | GS Finance",
  },
  description:
    "GS Finance is a lending management software, loan tracking app, and microfinance portal for daily collection, weekly finance, and vasool management across Tamil Nadu.",
  keywords: [
    "GS Finance",
    "lending management software",
    "loan tracking app",
    "microfinance portal",
    "finance collection app",
    "daily collection app",
    "weekly finance software",
    "vasool management app",
    "finance portal Tamil Nadu",
  ],
  openGraph: {
    title: "GS Finance – Lending & Daily Collection App",
    description:
      "Lending management software, loan tracking app, and daily/weekly vasool collection portal for Tamil Nadu finance businesses.",
    url: "https://financelender.vercel.app",
    siteName: "GS Finance",
    type: "website",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: APP_DISPLAY_NAME,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192x192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512x512.png", type: "image/png", sizes: "512x512" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
      { url: "/logo.png", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F0EDE5" },
    { media: "(prefers-color-scheme: dark)", color: "#131314" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <ThemeProvider>
          <ServiceWorkerRegister />
          {children}
          <Toaster position="top-center" richColors closeButton swipeDirections={["top", "left", "right"]} />
        </ThemeProvider>
      </body>
    </html>
  );
}
