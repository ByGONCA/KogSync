import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-canvas text-fg-default flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border-subtle bg-surface p-8 text-center space-y-6">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-primary/15 text-brand-primary font-bold text-lg mx-auto">
          404
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-fg-default">Page Not Found</h1>
          <p className="text-xs text-fg-muted leading-relaxed">
            The requested page does not exist or has been moved.
          </p>
        </div>

        <div>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            Return to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
