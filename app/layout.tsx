import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SAMANDAR’S AI EMPIRE",
  description: "Multi-platform AI automation workspace",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uz"><body>{children}</body></html>;
}
