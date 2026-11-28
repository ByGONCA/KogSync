import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const encryptionReady = Boolean(
    process.env.KOGSYNC_ENCRYPTION_KEY || process.env.INTEGRATION_TOKEN_ENCRYPTION_KEY
  );

  return NextResponse.json({ encryptionReady });
}
