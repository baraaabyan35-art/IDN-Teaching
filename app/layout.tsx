import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IDN Teaching · Portal Pengabdian Santri",
  description: "Panduan kegiatan mengajar dan ruang pengajuan santri IDN Boarding School.",
  other: { "page-type": "software", "site-kind": "software" },
  icons: {
    icon: "/idn-logo.png",
    shortcut: "/idn-logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" data-type="software">
      <body className="antialiased">{children}</body>
    </html>
  );
}

