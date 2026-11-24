/* eslint @next/next/no-page-custom-font: off */
import type { Metadata } from "next";
import "lenis/dist/lenis.css";
import "./globals.css";
import SmoothScrollProvider from "@/components/SmoothScrollProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import PageMascot from "@/components/PageMascot";
export const metadata: Metadata = {
  title: "SENAPHARM | UPTD Puskesmas Senayang",
  description: "Sistem manajemen persediaan obat dan BMHP UPTD Puskesmas Senayang."
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><head><link rel="preconnect" href="https://d2ol7oe51mr4n9.cloudfront.net"/><link rel="preload" as="image" href="https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/0992446b-d8ae-4de6-ba5a-28b7b1418390.webp"/><link rel="preload" as="image" href="https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/e3691ba0-88a5-4bf7-b45c-baf80052817d.webp"/><link rel="preconnect" href="https://fonts.googleapis.com"/><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous"/><link href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;500&family=Noto+Sans+Mono:wght@700&display=swap" rel="stylesheet"/></head><body><ThemeProvider><SmoothScrollProvider>{children}<PageMascot /></SmoothScrollProvider></ThemeProvider></body></html>;
}



