import { ShieldCheck, LockKeyhole, SlidersHorizontal, EyeOff } from "lucide-react";

const PRIVACY_PRINCIPLES = [
  {
    icon: LockKeyhole,
    title: "Explicit Authorization",
    description:
      "Every connected source requires deliberate authorization. Nothing is ingested without your explicit workspace connection.",
  },
  {
    icon: SlidersHorizontal,
    title: "Controlled Boundaries",
    description:
      "Define clear workspace boundaries so personal notes, team spaces, and external tools remain properly separated.",
  },
  {
    icon: EyeOff,
    title: "User-Controlled AI Access",
    description:
      "You decide which context spaces are prepared and which AI provider receives them — never hidden background sharing.",
  },
  {
    icon: ShieldCheck,
    title: "Privacy-Aware by Design",
    description:
      "Built around least-privilege access and transparent provenance so teams always know where context originates.",
  },
];

export function PrivacySection() {
  return (
    <section
      id="privacy"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            Your knowledge. Your permissions.{" "}
            <span className="text-[#8E8E93]">Your control.</span>
          </h2>
          <p className="mt-4 text-pretty text-[15px] leading-relaxed text-[#A1A1AA]">
            Connecting your tools only works if you stay in full command of what
            enters your workspace and what leaves it.
          </p>
        </div>

        <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {PRIVACY_PRINCIPLES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="privacy-col border-t border-white/[0.1] pt-6 text-center sm:text-left"
              >
                <Icon
                  className="mx-auto h-4 w-4 text-[#D4D4D8] sm:mx-0"
                  strokeWidth={1.6}
                />
                <h3 className="mt-4 text-sm font-semibold text-[#F4F4F5]">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
