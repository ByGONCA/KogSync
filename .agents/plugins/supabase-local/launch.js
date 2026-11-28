const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

// Resolve workspace root
const workspaceDir = path.resolve(__dirname, "..", "..", "..");
const envPath = path.join(workspaceDir, ".env");

let projectRef = "ehnjrafrjttiqqhtvdro";
let pat = process.env.SUPABASE_ACCESS_TOKEN || "";

if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  const urlMatch = envContent.match(/NEXT_PUBLIC_SUPABASE_URL=https?:\/\/([^.]+)\.supabase\.co/);
  if (urlMatch) {
    projectRef = urlMatch[1];
  }
  const patMatch = envContent.match(/SUPABASE_ACCESS_TOKEN=(sbp_[A-Za-z0-9_-]+)/);
  if (patMatch && !pat) {
    pat = patMatch[1];
  }
}

if (!pat) {
  // Check global DPAPI encrypted token as fallback
  try {
    const { execSync } = require("child_process");
    const psCmd = `Add-Type -AssemblyName System.Security; [System.Text.Encoding]::UTF8.GetString([System.Security.Cryptography.ProtectedData]::Unprotect([System.IO.File]::ReadAllBytes('C:\\\\Users\\\\gonca\\\\.gemini\\\\config\\\\supabase_pat.dat'), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser))`;
    pat = execSync(`powershell -NoProfile -Command "${psCmd}"`, { encoding: "utf8" }).trim();
  } catch {
    // Ignore fallback failure
  }
}

if (!pat) {
  console.error("[supabase-local] Missing SUPABASE_ACCESS_TOKEN. Add SUPABASE_ACCESS_TOKEN=sbp_... to .env");
  process.exit(1);
}

const args = [
  "-y",
  "@supabase/mcp-server-supabase@0.17.0",
  "--project-ref",
  projectRef,
  "--access-token",
  pat,
];

const child = spawn("npx.cmd", args, {
  env: { ...process.env, SUPABASE_ACCESS_TOKEN: pat },
  stdio: "inherit",
  shell: true,
});

child.on("exit", (code) => process.exit(code || 0));
child.on("error", (err) => {
  console.error("[supabase-local] Process error:", err);
  process.exit(1);
});
