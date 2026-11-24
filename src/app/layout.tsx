import type { Metadata } from "next";
import "lenis/dist/lenis.css";
import "./globals.css";
import SmoothScrollProvider from "@/components/SmoothScrollProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
export const metadata: Metadata = {
  title: "SENAPHARM | UPTD Puskesmas Senayang",
  description: "Sistem manajemen persediaan obat dan BMHP UPTD Puskesmas Senayang."
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><body><ThemeProvider><SmoothScrollProvider>{children}</SmoothScrollProvider></ThemeProvider></body></html>;
}
