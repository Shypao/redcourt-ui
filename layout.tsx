import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./desk.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = new URL(`${protocol}://${host}`);

  return {
    metadataBase: baseUrl,
    title: "RedCourt — Front Desk & Court Management",
    description: "Red Court Sports Center front desk, reservations, player billing, game history, and reporting.",
    icons: { icon: "/cba-logo.png", shortcut: "/cba-logo.png", apple: "/red-court-logo.png" },
    openGraph: {
      title: "RedCourt Front Desk",
      description: "Courts, reservations, players, billing, and reports in one fast counter workspace.",
      type: "website",
      images: [{ url: new URL("/og-redcourt-billing.png", baseUrl).toString(), width: 1536, height: 1024, alt: "RedCourt Queueing Center badminton courts and player billing" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "RedCourt Front Desk",
      description: "Courts, reservations, players, billing, and reports in one fast counter workspace.",
      images: [new URL("/og-redcourt-billing.png", baseUrl).toString()],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><body>{children}</body></html>;
}
