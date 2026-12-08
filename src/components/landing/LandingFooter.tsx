import Image from "next/image";

const FOOTER_LINKS = [
  { label: "Product", href: "#problem" },
  { label: "Ecosystem", href: "#ecosystem" },
  { label: "Pillars", href: "#pillars" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Privacy", href: "#privacy" },
  { label: "Early Access", href: "#early-access" },
];

export function LandingFooter() {
  return (
    <footer className="bg-[#060608] py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-8 border-b border-white/[0.06] pb-10 sm:flex-row sm:items-center">
          <div className="max-w-sm">
            <div className="flex items-center gap-2.5">
              <Image
                src="/official-logos/KogSync_mark_white_64.webp"
                alt="KogSync mark"
                width={22}
                height={22}
                className="rounded-md"
              />
              <span className="text-sm font-semibold tracking-tight text-[#F4F4F5]">
                KogSync
              </span>
              <span className="rounded-full border border-white/[0.1] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-[#A1A1AA]">
                Beta Preparation
              </span>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#71717A]">
              Your workspace. One connected brain. A context intelligence and
              knowledge synchronization platform currently in development.
            </p>
          </div>

          <nav aria-label="Footer navigation">
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {FOOTER_LINKS.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    className="text-xs font-medium text-[#A1A1AA] transition-colors hover:text-[#F4F4F5]"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-6 flex flex-col items-start justify-between gap-3 text-[11px] text-[#71717A] sm:flex-row sm:items-center">
          <p>
            Early-access emails are used solely for Beta progress and invitations.
          </p>
          <p className="font-mono">KogSync · Pre-Launch Showcase</p>
        </div>
      </div>
    </footer>
  );
}
