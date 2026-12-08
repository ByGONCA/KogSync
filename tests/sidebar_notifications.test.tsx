import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { INITIAL_INBOX_ITEMS } from "@/components/dashboard/InboxView";
import {
  NotificationProvider,
  ToastToneIcon,
} from "@/components/notifications/NotificationProvider";
import { SidebarNotificationDock } from "@/components/notifications/SidebarNotificationDock";

describe("SidebarNotificationDock & NotificationProvider", () => {
  it("renders unread inbox notification cards in the bottom-left sidebar dock", () => {
    const html = renderToStaticMarkup(
      <NotificationProvider
        inboxItems={INITIAL_INBOX_ITEMS}
        onUpdateInboxItems={vi.fn()}
      >
        <SidebarNotificationDock collapsed={false} />
      </NotificationProvider>
    );

    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain("Personal workspace provisioned");
    expect(html).toContain("Context index ready for native notes");
    expect(html).not.toContain("Mark all read");
  });

  it("renders compact notification badge button when sidebar is collapsed", () => {
    const html = renderToStaticMarkup(
      <NotificationProvider
        inboxItems={INITIAL_INBOX_ITEMS}
        onUpdateInboxItems={vi.fn()}
      >
        <SidebarNotificationDock collapsed={true} />
      </NotificationProvider>
    );

    expect(html).toContain('aria-label="Notifications (2)"');
    expect(html).toContain(">2<");
  });

  it("renders semantic tone icons for success, error, warning, and info alerts", () => {
    const successHtml = renderToStaticMarkup(<ToastToneIcon tone="success" />);
    const errorHtml = renderToStaticMarkup(<ToastToneIcon tone="error" />);
    const warningHtml = renderToStaticMarkup(<ToastToneIcon tone="warning" />);
    const infoHtml = renderToStaticMarkup(<ToastToneIcon tone="info" />);

    expect(successHtml).toContain("text-emerald-500");
    expect(errorHtml).toContain("text-rose-500");
    expect(warningHtml).toContain("text-amber-500");
    expect(infoHtml).toContain("text-fg-muted");
  });
});
