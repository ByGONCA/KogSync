import type { DashboardViewId } from "@/components/dashboard/types";

export const VIEW_TO_PATH: Record<DashboardViewId, string> = {
  dashboard: "/dashboard",
  ask: "/ask",
  inbox: "/inbox",
  emails: "/emails",
  calendar: "/calendar",
  notes: "/pages",
  memory: "/memory",
  tasks: "/tasks",
  whiteboards: "/whiteboards",
  meetings: "/meetings",
  documents: "/documents",
  contracts: "/contracts",
  collections: "/collections",
  workflows: "/workflows",
  automations: "/automations",
  analytics: "/analytics",
  invoices: "/invoices",
  settings: "/settings",
};

const PATH_ENTRIES = Object.entries(VIEW_TO_PATH) as [DashboardViewId, string][];

export function pathToView(pathname: string | null | undefined): DashboardViewId {
  if (!pathname) return "dashboard";
  const match = PATH_ENTRIES.find(
    ([, route]) => pathname === route || pathname.startsWith(`${route}/`)
  );
  return match ? match[0] : "dashboard";
}

export const PROTECTED_APP_PATHS = Object.values(VIEW_TO_PATH);
