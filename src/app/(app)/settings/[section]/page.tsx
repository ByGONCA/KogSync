import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  SETTINGS_SECTION_IDS,
  SETTINGS_SECTION_TITLES,
  isSettingsSectionId,
} from "@/lib/settings-sections";

export function generateStaticParams() {
  return SETTINGS_SECTION_IDS.map((section) => ({ section }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}): Promise<Metadata> {
  const { section } = await params;
  if (!isSettingsSectionId(section)) {
    return { title: "Settings · KogSync" };
  }
  return {
    title: `${SETTINGS_SECTION_TITLES[section]} · Settings · KogSync`,
  };
}

export default async function SettingsSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!isSettingsSectionId(section)) {
    notFound();
  }
  return null;
}
