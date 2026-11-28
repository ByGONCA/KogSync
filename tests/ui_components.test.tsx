import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { HoldButton } from "@/components/ui/hold-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";

describe("UI Foundational Components", () => {
  it("merges class names correctly with cn()", () => {
    const result = cn("px-2 py-1", "px-4", { "bg-surface": true, "text-red-500": false });
    expect(result).toBe("py-1 px-4 bg-surface");
  });

  it("renders Button with default variant and accessible attributes", () => {
    const html = renderToStaticMarkup(<Button aria-label="Submit action">Submit</Button>);
    expect(html).toContain("bg-brand-primary");
    expect(html).toContain("Submit");
    expect(html).toContain('aria-label="Submit action"');
  });

  it("renders Button with primary, secondary, and tertiary variants sharing uniform border and radius", () => {
    const primaryHtml = renderToStaticMarkup(<Button variant="primary">Create</Button>);
    const secondaryHtml = renderToStaticMarkup(<Button variant="secondary">Folder</Button>);
    const tertiaryHtml = renderToStaticMarkup(<Button variant="tertiary">Clear</Button>);

    for (const html of [primaryHtml, secondaryHtml, tertiaryHtml]) {
      expect(html).toContain("rounded-lg");
      expect(html).toContain("border");
    }

    expect(primaryHtml).toContain("bg-brand-primary");
    expect(secondaryHtml).toContain("bg-elevated");
    expect(tertiaryHtml).toContain("bg-transparent");
  });

  it("renders Input with dark-slate tokens, placeholder, and aria-invalid error styling support", () => {
    const html = renderToStaticMarkup(<Input type="email" placeholder="user@kogsync.io" aria-invalid="true" required />);
    expect(html).toContain('type="email"');
    expect(html).toContain('placeholder="user@kogsync.io"');
    expect(html).toContain("bg-surface");
    expect(html).toContain("border-border-subtle");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("aria-invalid:border-status-error");
  });

  it("renders Label with accessible class names", () => {
    const html = renderToStaticMarkup(<Label htmlFor="email-input">Email Address</Label>);
    expect(html).toContain('for="email-input"');
    expect(html).toContain("Email Address");
    expect(html).toContain("text-text-primary");
  });

  it("renders Card and its subcomponents with surface token hierarchy", () => {
    const html = renderToStaticMarkup(
      <Card>
        <CardHeader>
          <CardTitle>Workspace Overview</CardTitle>
          <CardDescription>Managed enterprise context</CardDescription>
        </CardHeader>
        <CardContent>
          <p>Context items synchronized.</p>
        </CardContent>
        <CardFooter>
          <Button size="sm">Refresh</Button>
        </CardFooter>
      </Card>
    );

    expect(html).toContain("bg-surface");
    expect(html).toContain("border-border-subtle");
    expect(html).toContain("Workspace Overview");
    expect(html).toContain("Managed enterprise context");
    expect(html).toContain("Context items synchronized.");
  });

  it("renders HoldButton with inner progress bars and hold-to-confirm accessibility attributes", () => {
    const html = renderToStaticMarkup(
      <HoldButton type="submit" progressClassName="bg-rose-500/30" barClassName="bg-rose-600">
        Sign out
      </HoldButton>
    );

    expect(html).toContain('type="submit"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-description="Press and hold Space or Enter to confirm"');
    expect(html).toContain('title="Hold to confirm"');
    expect(html).toContain("overflow-hidden");
    expect(html).toContain("isolate");
    expect(html).toContain("scaleX(0)");
    expect(html).toContain("bg-rose-500/30");
    expect(html).toContain("bg-rose-600");
    expect(html).toContain("Sign out");
  });
});
