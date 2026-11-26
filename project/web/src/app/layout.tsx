import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zentio ERP — AI-Native Retail & Supply Chain Workspace",
  description:
    "Role-aware multi-agent ERP workspace (POS, inventory & GRN, human approvals, agent traces) by Team Neural Drift (SLIIT).",
  icons: { icon: "/zentio-mark.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas text-slate-900 antialiased">{children}</body>
    </html>
  );
}
