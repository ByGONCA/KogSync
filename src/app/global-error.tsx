"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function RootGlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[KogSync Root Error Boundary]:", error);
    if (typeof window !== "undefined" && window.location.pathname !== "/404") {
      window.location.replace("/404");
    }
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#060608] text-[#f4f4f5] flex items-center justify-center p-6 font-sans antialiased">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#121316] p-8 text-center space-y-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#15803d]/20 text-[#16a34a] font-bold text-lg mx-auto">
            404
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold tracking-tight">Page Not Found</h1>
            <p className="text-xs text-white/60 leading-relaxed">
              The requested page does not exist or has been moved.
            </p>
          </div>
          <div>
            <Link
              href="/dashboard"
              className="inline-flex h-8 items-center justify-center rounded-xl bg-[#15803d] px-3 text-xs font-medium text-white hover:opacity-90"
            >
              Return to Dashboard
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
