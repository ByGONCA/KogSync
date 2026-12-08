import { LogoMark } from "./LogoMark";

const FRAGMENTED_ROWS = [
  {
    source: "Stripe",
    logo: "/Logos/stripe.svg",
    title: "Revenue, Billing & Runway",
    detail: "Subscription metrics and invoices live apart from product context.",
  },
  {
    source: "Slack",
    logo: "/Logos/slack-icon.svg",
    title: "Founder & Team Threads",
    detail: "Critical context gets buried under hundreds of daily messages.",
  },
  {
    source: "GitHub",
    logo: "/Logos/github-icon.svg",
    invert: true,
    title: "Pull Requests & Reviews",
    detail: "Technical rationale stays locked inside code diffs and comments.",
  },
  {
    source: "Linear",
    logo: "/Logos/linear-icon.svg",
    invert: true,
    title: "Cycles & Blockers",
    detail: "Tasks lack the surrounding background needed for fast resolution.",
  },
];

export function ProblemSection() {
  return (
    <section
      id="problem"
      className="border-b border-white/[0.08] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-5xl px-5 sm:px-8">
        <div className="reveal-item mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.035em] text-[#F4F4F5] sm:text-4xl lg:leading-[1.1]">
            Your knowledge lives everywhere.{" "}
            <span className="text-[#8E8E93]">
              Your context shouldn&apos;t.
            </span>
          </h2>
          <p className="mt-5 text-[15px] leading-relaxed text-[#A1A1AA]">
            Founders and lean teams repeatedly reconstruct information that
            already exists across code, conversations, and billing tools — while
            AI agents lack the unified context required to help.
          </p>
        </div>

        <div className="mx-auto mt-14 max-w-3xl divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {FRAGMENTED_ROWS.map((row) => (
            <div
              key={row.source}
              className="problem-row flex flex-col gap-2 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
            >
              <div className="flex items-center gap-3.5">
                <LogoMark
                  src={row.logo}
                  alt={row.source}
                  size={17}
                  invertOnDark={row.invert}
                />
                <span className="text-sm font-medium text-[#F4F4F5]">
                  {row.title}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#71717A] sm:max-w-xs sm:text-right">
                {row.detail}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
