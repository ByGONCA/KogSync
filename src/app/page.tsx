import type { Metadata } from "next";
import { headers } from "next/headers";
import { LandingPage } from "@/components/landing/LandingPage";

function getMetadataBase(): URL {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured);
    } catch {
      // Fall back to default canonical URL
    }
  }
  return new URL("https://kogsync.com");
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  title: "KogSync — Your workspace. One connected brain.",
  description:
    "KogSync is a context intelligence and knowledge synchronization platform currently in development. Connect your knowledge and prepare coherent context for people and AI agents.",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "KogSync — Your workspace. One connected brain.",
    description:
      "Connect your knowledge. Keep your context synchronized. Give humans and AI agents the information they need to work effectively.",
    type: "website",
    images: [
      {
        url: "/official-logos/KogSync_banner_1920.webp",
        width: 1920,
        height: 1080,
        alt: "KogSync — Context Intelligence Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "KogSync — Your workspace. One connected brain.",
    description:
      "Knowledge is scattered across tools, documents and conversations. KogSync brings it together into one connected context layer.",
    images: ["/official-logos/KogSync_banner_1920.webp"],
  },
};

export default async function HomePage() {
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const baseUrl = getMetadataBase().origin;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "KogSync",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: baseUrl,
    description:
      "KogSync is a context intelligence and knowledge synchronization platform currently in development for Beta.",
    featureList: [
      "Knowledge Synchronization",
      "Knowledge Relationships and Organization",
      "Context Workspace",
      "User-Controlled AI Contextual Processing",
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <LandingPage turnstileSiteKey={turnstileSiteKey} />
    </>
  );
}
