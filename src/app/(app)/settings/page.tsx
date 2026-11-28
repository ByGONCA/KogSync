import { redirect } from "next/navigation";
import { DEFAULT_SETTINGS_SECTION } from "@/lib/settings-sections";

export default function SettingsIndexPage() {
  redirect(`/settings/${DEFAULT_SETTINGS_SECTION}`);
}
