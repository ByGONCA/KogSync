"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import NotFound from "./not-found";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    console.error("[KogSync Foundation Error Boundary]:", error);
    router.replace("/404");
  }, [error, router]);

  return <NotFound />;
}
