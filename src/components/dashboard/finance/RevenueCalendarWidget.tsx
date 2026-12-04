"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export interface RevenueCalendarDay {
  date: string; // YYYY-MM-DD
  total: number;
  byProvider: Record<string, number>;
}

interface RevenueCalendarWidgetProps {
  dailyRevenue: RevenueCalendarDay[];
  currency?: string;
  compact?: boolean;
}

const PROVIDER_LOGO: Record<string, { name: string; logo: string; darkInvert?: boolean }> = {
  stripe: { name: "Stripe", logo: "/Logos/stripe.svg" },
  paypal: { name: "PayPal", logo: "/Logos/paypal.svg" },
  square: { name: "Square", logo: "/Logos/square.svg", darkInvert: true },
  shopify: { name: "Shopify", logo: "/Logos/shopify.svg" },
  quickbooks: { name: "QuickBooks", logo: "/Logos/quickbooks.svg" },
  xero: { name: "Xero", logo: "/Logos/xero.svg" },
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatCompactCurrency(amount: number, currency: string): string {
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : `${currency} `;
  if (amount === 0) return "—";
  if (Math.abs(amount) >= 1000) {
    const k = amount / 1000;
    return `${sym}${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return `${sym}${Math.round(amount)}`;
}

function formatFullCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${Math.round(amount)} ${currency}`;
  }
}

export function RevenueCalendarWidget({
  dailyRevenue,
  currency = "USD",
  compact = false,
}: RevenueCalendarWidgetProps) {
  const initialDate = useMemo(() => {
    if (dailyRevenue.length > 0) {
      const latest = dailyRevenue[dailyRevenue.length - 1].date;
      const [y, m] = latest.split("-").map(Number);
      if (y && m) return new Date(Date.UTC(y, m - 1, 1));
    }
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }, [dailyRevenue]);

  const [viewMonth, setViewMonth] = useState<Date>(initialDate);
  const [selectedDate, setSelectedDate] = useState<string | null>(() =>
    dailyRevenue.length > 0 ? dailyRevenue[dailyRevenue.length - 1].date : null
  );

  const dayMap = useMemo(() => {
    const map = new Map<string, RevenueCalendarDay>();
    for (const d of dailyRevenue) map.set(d.date, d);
    return map;
  }, [dailyRevenue]);

  const year = viewMonth.getUTCFullYear();
  const month = viewMonth.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // Convert Sunday=0..Saturday=6 -> Monday=0..Sunday=6
  const firstDayMonIdx = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;

  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}-`;
  const monthTotal = useMemo(() => {
    let sum = 0;
    for (const d of dailyRevenue) {
      if (d.date.startsWith(monthPrefix)) sum += d.total;
    }
    return sum;
  }, [dailyRevenue, monthPrefix]);

  const cells = useMemo(() => {
    const list: Array<{
      dateKey: string;
      dayNum: number;
      weekdayLabel: string;
      shortLabel: string;
      entry?: RevenueCalendarDay;
    }> = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${monthPrefix}${String(day).padStart(2, "0")}`;
      const wdIdx = (firstDayMonIdx + day - 1) % 7;
      list.push({
        dateKey,
        dayNum: day,
        weekdayLabel: WEEKDAYS[wdIdx],
        shortLabel: `${SHORT_MONTHS[month]} ${day}`,
        entry: dayMap.get(dateKey),
      });
    }
    return list;
  }, [daysInMonth, monthPrefix, firstDayMonIdx, month, dayMap]);

  const selectedEntry = selectedDate ? dayMap.get(selectedDate) : undefined;
  const selectedCell = selectedDate ? cells.find((c) => c.dateKey === selectedDate) : undefined;

  return (
    <div className="space-y-3">
      {/* Top Bar: Month Year + Total + Arrows */}
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-fg-default">
          {FULL_MONTHS[month]} {year}
        </h3>

        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold tabular-nums text-fg-default">
            {formatFullCurrency(monthTotal, currency)}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setViewMonth(new Date(Date.UTC(year, month - 1, 1)))}
              className="rounded-lg border border-border-subtle bg-elevated p-1 text-fg-muted hover:text-fg-default cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setViewMonth(new Date(Date.UTC(year, month + 1, 1)))}
              className="rounded-lg border border-border-subtle bg-elevated p-1 text-fg-muted hover:text-fg-default cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 7-Column Calendar Grid */}
      <div className={`grid gap-2 ${selectedEntry && !compact ? "grid-cols-1 lg:grid-cols-4" : "grid-cols-1"}`}>
        <div className={`${selectedEntry && !compact ? "lg:col-span-3" : ""} grid grid-cols-7 gap-1.5`}>
          {Array.from({ length: firstDayMonIdx }).map((_, i) => (
            <div key={`empty-${i}`} className="hidden sm:block rounded-xl bg-transparent" />
          ))}

          {cells.map((cell) => {
            const providers = cell.entry
              ? Object.entries(cell.entry.byProvider)
                  .filter(([, amt]) => amt > 0)
                  .map(([pid]) => pid)
              : [];
            const isSelected = selectedDate === cell.dateKey;
            const total = cell.entry?.total ?? 0;

            return (
              <button
                key={cell.dateKey}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${cell.shortLabel}: ${formatFullCurrency(total, currency)}`}
                onClick={() => setSelectedDate(isSelected ? null : cell.dateKey)}
                className={`flex flex-col justify-between rounded-xl border p-2 text-left min-h-[68px] cursor-pointer ${
                  isSelected
                    ? "border-brand-primary/60 bg-brand-primary/10"
                    : total > 0
                      ? "border-border-subtle bg-elevated/60 hover:border-border-strong"
                      : "border-border-subtle/50 bg-elevated/20 hover:border-border-subtle"
                }`}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <div className="flex items-center -space-x-1.5 min-h-[16px]">
                    {providers.slice(0, 3).map((pid) => {
                      const pMeta = PROVIDER_LOGO[pid];
                      if (!pMeta) return null;
                      return (
                        <span
                          key={pid}
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-subtle bg-surface p-0.5"
                          title={pMeta.name}
                        >
                          <img
                            src={pMeta.logo}
                            alt={pMeta.name}
                            className={`h-2.5 w-2.5 object-contain ${pMeta.darkInvert ? "dark:invert" : ""}`}
                          />
                        </span>
                      );
                    })}
                  </div>
                  <span className="text-[9px] font-medium text-fg-subtle">{cell.weekdayLabel}</span>
                </div>

                <div className="mt-2">
                  <p
                    className={`text-xs font-semibold tabular-nums leading-tight ${
                      total > 0 ? "text-fg-default" : "text-fg-subtle/60"
                    }`}
                  >
                    {formatCompactCurrency(total, currency)}
                  </p>
                  <p className="text-[9px] text-fg-subtle mt-0.5">{cell.shortLabel}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Breakdown Card (inspired by screenshot's expanded day tile) */}
        {selectedEntry && !compact && (
          <div className="rounded-xl border border-border-strong bg-elevated/60 p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <p className="text-[11px] font-medium text-fg-subtle">
                {selectedCell ? `${selectedCell.weekdayLabel} · ${selectedCell.shortLabel}` : selectedDate}
              </p>
              <div className="space-y-2">
                {Object.entries(selectedEntry.byProvider)
                  .sort((a, b) => b[1] - a[1])
                  .map(([pid, amt]) => {
                    const pMeta = PROVIDER_LOGO[pid] ?? { name: pid, logo: "/Logos/webhooks.svg" };
                    return (
                      <div key={pid} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={pMeta.logo}
                            alt={pMeta.name}
                            className={`h-4 w-4 object-contain shrink-0 ${pMeta.darkInvert ? "dark:invert" : ""}`}
                          />
                          <span className="text-fg-muted truncate">{pMeta.name}</span>
                        </div>
                        <span className="font-medium tabular-nums text-fg-default">
                          {formatFullCurrency(amt, currency)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>

            <div className="border-t border-border-subtle pt-2.5 flex items-center justify-between">
              <span className="text-[11px] text-fg-subtle">Day Total</span>
              <span className="text-sm font-semibold tabular-nums text-fg-default">
                {formatCompactCurrency(selectedEntry.total, currency)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
