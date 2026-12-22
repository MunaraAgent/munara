import type { Metadata } from "next";
import "./fonts.css";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { ConnectWalletModal } from "@/components/wallet/ConnectWalletModal";
import { Web3AndAuthProvider } from "@/providers/Web3AndAuthProvider";

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: `${BRAND.name} · ${BRAND.tagline}`,
  description: BRAND.description,
  alternates: {
    canonical: BRAND.url,
    types: {
      "application/rss+xml": `${BRAND.url}/feed.xml`,
    },
  },
  openGraph: {
    type: "website",
    url: BRAND.url,
    siteName: BRAND.name,
    title: `${BRAND.name} · ${BRAND.tagline}`,
    description: BRAND.description,
  },
  twitter: {
    card: "summary_large_image",
    site: BRAND.xHandle,
    creator: BRAND.xHandle,
    title: `${BRAND.name} · ${BRAND.tagline}`,
    description: BRAND.description,
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: BRAND.name,
      url: BRAND.url,
      logo: `${BRAND.url}/brand/munara-symbol.svg`,
      sameAs: [BRAND.links.x, BRAND.links.github],
    },
    {
      "@type": "SoftwareApplication",
      name: `${BRAND.name} OTC Protocol`,
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web, Solana Mainnet",
      url: BRAND.url,
      description: BRAND.description,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="alternate" type="application/rss+xml" title="Munara Protocol Feed" href="/feed.xml" />
        <link rel="api-catalog" href="/api/v1/openapi.json" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      </head>
      <body className="antialiased">
        <Web3AndAuthProvider>
          {children}
          <ConnectWalletModal />
        </Web3AndAuthProvider>
      </body>
    </html>
  );
}
