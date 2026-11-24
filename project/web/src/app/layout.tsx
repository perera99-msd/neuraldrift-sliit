import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zentio ERP — Multi-Agent Retail & Supply Chain Copilot",
  description:
    "Role-aware Multi-Agent ERP dashboard (POS Screen, Approval Queue, Agent Chat & Live Trace Viewer) by Team Neural Drift (SLIIT).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
