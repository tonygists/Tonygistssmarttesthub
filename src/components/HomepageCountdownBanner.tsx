import React, { useEffect, useMemo, useState } from 'react';
import { CountdownEvent } from '../types';
import { COUNTDOWN_CATEGORY_LABELS, COUNTDOWN_COLOR_PRESETS } from '../utils/countdownPresets';

function pad2(n: number): string {
  const v = Math.max(0, Math.floor(n));
  return v < 10 ? `0${v}` : String(v);
}

function formatEventDate(iso?: string, timezone?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const opts: Intl.DateTimeFormatOptions = {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    };
    if (timezone && timezone !== 'local') {
      try {
        return new Intl.DateTimeFormat(undefined, {
          ...opts,
          timeZone: timezone,
          timeZoneName: 'short'
        }).format(d);
      } catch {
        // Fallback to browser timezone
      }
    }
    return new Intl.DateTimeFormat(undefined, opts).format(d);
  } catch {
    return '';
  }
}

export const HomepageCountdownBanner: React.FC = () => {
  const [events, setEvents] = useState<CountdownEvent[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let active = true;

    const loadPublicCountdowns = async () => {
      try {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        const res = await fetch(
          `/api/public/countdowns?host=${encodeURIComponent(host)}&_t=${Date.now()}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!active || !data?.success) return;

        if (data.serverTime) {
          const serverMs = Date.parse(data.serverTime);
          if (!Number.isNaN(serverMs)) {
            setClockOffsetMs(serverMs - Date.now());
          }
        }

        const list = Array.isArray(data.events) ? (data.events as CountdownEvent[]) : [];
        setEvents(list);
        setSelectedIndex((prev) => (prev < list.length ? prev : 0));
      } catch {
        // Non-blocking on public homepage
      }
    };

    loadPublicCountdowns();
    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        loadPublicCountdowns();
      }
    }, 30000);

    const onFocus = () => loadPublicCountdowns();
    window.addEventListener('focus', onFocus);

    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    if (events.length === 0) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [events.length]);

  const activeEvent = events[selectedIndex] || events[0] || null;

  const remaining = useMemo(() => {
    if (!activeEvent) return { expired: true, d: 0, h: 0, m: 0, s: 0 };
    const targetMs = Date.parse(activeEvent.targetDate);
    if (Number.isNaN(targetMs)) return { expired: true, d: 0, h: 0, m: 0, s: 0 };
    const diff = targetMs - (nowMs + clockOffsetMs);
    if (diff <= 0) return { expired: true, d: 0, h: 0, m: 0, s: 0 };
    const totalSec = Math.floor(diff / 1000);
    return {
      expired: false,
      d: Math.floor(totalSec / 86400),
      h: Math.floor((totalSec % 86400) / 3600),
      m: Math.floor((totalSec % 3600) / 60),
      s: totalSec % 60
    };
  }, [activeEvent, clockOffsetMs, nowMs]);

  if (!activeEvent) {
    return null;
  }

  const theme = activeEvent.theme === 'light' ? 'light' : 'dark';
  const isLight = theme === 'light';
  const preset =
    COUNTDOWN_COLOR_PRESETS[activeEvent.colorPreset] || COUNTDOWN_COLOR_PRESETS.royal_aurora;
  const base = isLight ? preset.lightColors : preset.darkColors;
  const custom = activeEvent.customColors || {};

  const bg1 = custom.backgroundPrimary?.trim() || base.backgroundPrimary;
  const bg2 = custom.backgroundSecondary?.trim() || base.backgroundSecondary;
  const accent1 = custom.accentPrimary?.trim() || base.accentPrimary;
  const accent2 = custom.accentSecondary?.trim() || base.accentSecondary;
  const textColor = custom.textColor?.trim() || base.textColor;
  const cardBg = custom.cardBgColor?.trim() || base.cardBgColor;

  const stops =
    custom.accentPrimary || custom.accentSecondary
      ? [accent1, '#7c3aed', '#ec4899', accent2]
      : preset.gradientStops;

  const gradientCss = `linear-gradient(125deg, ${stops.join(', ')})`;
  const mutedText = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.80)';
  const outerBorder = isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.16)';
  const tileBorder = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
  const bgImageUrl = (activeEvent.backgroundImageUrl || '').trim();
  const formattedDate = formatEventDate(activeEvent.targetDate, activeEvent.timezone);
  const categoryLabel = COUNTDOWN_CATEGORY_LABELS[activeEvent.category] || 'Special Event';
  const isCompact = activeEvent.layoutStyle === 'compact_bar';

  return (
    <section
      aria-label="Live Event Countdown"
      className="max-w-7xl w-full mx-auto px-4 pt-6"
    >
      <div
        className="relative w-full overflow-hidden rounded-2xl"
        style={{
          border: `1px solid ${outerBorder}`,
          background: `linear-gradient(135deg, ${bg1} 0%, ${bg2} 100%)`,
          color: textColor,
          boxShadow: '0 22px 50px -20px rgba(15, 23, 42, 0.55)'
        }}
      >
        {bgImageUrl && (
          <>
            <img
              src={bgImageUrl}
              alt={activeEvent.title}
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              style={{ opacity: isLight ? 0.32 : 0.45 }}
            />
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: isLight
                  ? 'linear-gradient(180deg, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.88) 100%)'
                  : 'linear-gradient(180deg, rgba(10,15,30,0.68) 0%, rgba(10,15,30,0.86) 100%)'
              }}
            />
          </>
        )}

        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: gradientCss,
            opacity: bgImageUrl ? (isLight ? 0.24 : 0.30) : isLight ? 0.16 : 0.28
          }}
        />

        <div className="relative z-10 h-1 w-full" style={{ background: gradientCss }} />

        <div
          className={`relative z-10 flex flex-col gap-5 ${
            isCompact ? 'p-4 sm:px-6 sm:py-4' : 'p-5 sm:p-7'
          }`}
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold"
                style={{ color: mutedText }}
              >
                <span style={{ color: accent1, fontWeight: 700 }}>{categoryLabel}</span>
                {formattedDate && (
                  <>
                    <span className="opacity-50">·</span>
                    <span>{formattedDate}</span>
                  </>
                )}
              </div>

              <h2
                className="text-xl font-extrabold tracking-tight sm:text-2xl lg:text-3xl break-words"
                style={{ color: textColor }}
              >
                {activeEvent.title}
              </h2>

              {Boolean(activeEvent.description) && (
                <p
                  className="max-w-2xl text-xs leading-relaxed sm:text-sm break-words"
                  style={{ color: mutedText }}
                >
                  {activeEvent.description}
                </p>
              )}
            </div>

            <div className="w-full shrink-0 lg:w-[460px]">
              {remaining.expired ? (
                <div
                  className="rounded-xl px-5 py-4 text-center"
                  style={{
                    background: cardBg,
                    border: `1px solid ${tileBorder}`,
                    backdropFilter: 'blur(12px)'
                  }}
                >
                  <p className="text-sm font-extrabold sm:text-base" style={{ color: textColor }}>
                    {activeEvent.completionMessage ||
                      'The countdown is complete! The event is now live.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    {
                      label: 'Days',
                      value: remaining.d > 99 ? String(remaining.d) : pad2(remaining.d)
                    },
                    { label: 'Hours', value: pad2(remaining.h) },
                    { label: 'Minutes', value: pad2(remaining.m) },
                    { label: 'Seconds', value: pad2(remaining.s) }
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="relative flex flex-col items-center justify-center overflow-hidden rounded-xl px-2 py-3 text-center"
                      style={{
                        background: cardBg,
                        border: `1px solid ${tileBorder}`,
                        backdropFilter: 'blur(12px)'
                      }}
                    >
                      <span
                        className="font-mono text-2xl font-extrabold tabular-nums tracking-tight sm:text-3xl"
                        style={{ color: textColor, lineHeight: 1.05 }}
                      >
                        {unit.value}
                      </span>
                      <span
                        className="mt-1 text-[10px] font-bold uppercase tracking-widest"
                        style={{ color: mutedText }}
                      >
                        {unit.label}
                      </span>
                      <span
                        className="pointer-events-none absolute bottom-0 left-[16%] right-[16%] h-[2px] rounded-full opacity-85"
                        style={{ background: gradientCss }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {(events.length > 1 || activeEvent.showBranding !== false) && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-3 text-xs"
              style={{ borderTop: `1px solid ${outerBorder}`, color: mutedText }}
            >
              {events.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {events.map((ev, idx) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedIndex(idx)}
                      className="rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity"
                      style={{
                        background: idx === selectedIndex ? accent1 : cardBg,
                        color: idx === selectedIndex ? '#ffffff' : textColor,
                        border: `1px solid ${tileBorder}`
                      }}
                    >
                      {ev.title}
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}

              {activeEvent.showBranding !== false && (
                <a
                  href={activeEvent.brandingUrl || 'https://sth.tonygists.name.ng'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-bold hover:underline"
                  style={{ color: textColor }}
                >
                  <span
                    className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] text-[10px] font-black text-white"
                    style={{ background: gradientCss }}
                  >
                    T
                  </span>
                  {activeEvent.brandingText || 'Powered by Tonygists'}
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
