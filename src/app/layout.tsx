import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";

export const metadata: Metadata = {
  title: { default: "SMART POS", template: "%s · SMART POS" },
  description: "Point of sale and business management for shops in Lesotho and beyond.",
  applicationName: "SMART POS",
  icons: { apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "SMART POS", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f1f4f8" }, { media: "(prefers-color-scheme: dark)", color: "#0c1218" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh antialiased"><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
