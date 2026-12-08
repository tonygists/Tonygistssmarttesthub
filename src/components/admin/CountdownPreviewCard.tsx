import React, { useEffect, useMemo, useState } from 'react';
import { Monitor, Smartphone, Tablet, Sparkles, RotateCcw } from 'lucide-react';
import { CountdownEvent } from '../../types';
import { COUNTDOWN_CATEGORY_LABELS, COUNTDOWN_COLOR_PRESETS } from '../../utils/countdownPresets';

interface CountdownPreviewCardProps {
  event: Partial<CountdownEvent>;
  compactControls?: boolean;
}

function pad2(n: number): string {
  const v = Math.max(0, Math.floor(n));
  return v < 10 ? `0${v}` : String(v);
}

function formatPreviewDate(iso?: string, timezone?: string): string {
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
        return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: timezone, timeZoneName: 'short' }).format(d);
      } catch {
        // Fallback to browser timezone
      }
    }
    return new Intl.DateTimeFormat(undefined, opts).format(d);
  } catch {
    return '';
  }
}

export const CountdownPreviewCard: React.FC<CountdownPreviewCardProps> = ({
  event,
  compactControls = false
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [simulateComplete, setSimulateComplete] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const theme = event.theme === 'light' ? 'light' : 'dark';
  const presetKey = event.colorPreset || 'royal_aurora';
  const preset = COUNTDOWN_COLOR_PRESETS[presetKey] || COUNTDOWN_COLOR_PRESETS.royal_aurora;
  const base = theme === 'light' ? preset.lightColors : preset.darkColors;
  const custom = event.customColors || {};

  const bg1 = custom.backgroundPrimary?.trim() || base.backgroundPrimary;
  const bg2 = custom.backgroundSecondary?.trim() || base.backgroundSecondary;
  const accent1 = custom.accentPrimary?.trim() || base.accentPrimary;
  const accent2 = custom.accentSecondary?.trim() || base.accentSecondary;
  const textColor = custom.textColor?.trim() || base.textColor;
  const cardBg = custom.cardBgColor?.trim() || base.cardBgColor;

  const stops = useMemo(() => {
    if (custom.accentPrimary || custom.accentSecondary) {
      return [accent1, '#7c3aed', '#ec4899', accent2];
    }
    return preset.gradientStops;
  }, [accent1, accent2, custom.accentPrimary, custom.accentSecondary, preset.gradientStops]);

  const gradientCss = `linear-gradient(125deg, ${stops.join(', ')})`;
  const isLight = theme === 'light';
  const mutedText = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.78)';
  const outerBorder = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
  const tileBorder = isLight ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.16)';
  const isCompact = event.layoutStyle === 'compact_bar';
  const bgImageUrl = (event.backgroundImageUrl || '').trim();

  const remaining = useMemo(() => {
    if (simulateComplete) {
      return { expired: true, d: 0, h: 0, m: 0, s: 0 };
    }
    const targetMs = event.targetDate ? Date.parse(event.targetDate) : NaN;
    if (Number.isNaN(targetMs)) {
      return { expired: false, d: 14, h: 6, m: 32, s: 18 };
    }
    const diff = targetMs - nowMs;
    if (diff <= 0) {
      return { expired: true, d: 0, h: 0, m: 0, s: 0 };
    }
    const totalSec = Math.floor(diff / 1000);
    return {
      expired: false,
      d: Math.floor(totalSec / 86400),
      h: Math.floor((totalSec % 86400) / 3600),
      m: Math.floor((totalSec % 3600) / 60),
      s: totalSec % 60
    };
  }, [event.targetDate, nowMs, simulateComplete]);

  const viewportMaxWidth =
    viewport === 'mobile' ? '360px' : viewport === 'tablet' ? '560px' : '100%';

  const formattedDate = formatPreviewDate(event.targetDate, event.timezone);
  const categoryLabel = COUNTDOWN_CATEGORY_LABELS[event.category || 'custom'] || 'Special Event';

  return (
    <div className="space-y-3">
      {!compactControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                viewport === 'desktop'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                viewport === 'tablet'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
              Tablet
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                viewport === 'mobile'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSimulateComplete((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
              simulateComplete
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {simulateComplete ? (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                Back to Timer
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Preview Completion
              </>
            )}
          </button>
        </div>
      )}

      <div className="flex justify-center rounded-xl border border-dashed border-slate-200 bg-slate-100/70 p-3 overflow-hidden">
        <div
          className="w-full transition-all duration-200"
          style={{ maxWidth: viewportMaxWidth }}
        >
          <div
            className="relative w-full overflow-hidden rounded-[20px]"
            style={{
              border: `1px solid ${outerBorder}`,
              background: `linear-gradient(135deg, ${bg1} 0%, ${bg2} 100%)`,
              color: textColor,
              boxShadow: '0 20px 45px -18px rgba(15, 23, 42, 0.35)'
            }}
          >
            {bgImageUrl && (
              <>
                <img
                  src={bgImageUrl}
                  alt={event.title || 'Countdown background'}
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
                opacity: bgImageUrl ? (isLight ? 0.25 : 0.32) : isLight ? 0.16 : 0.28
              }}
            />

            <div className="relative z-10 h-1 w-full" style={{ background: gradientCss }} />

            <div
              className="relative z-10 flex flex-col"
              style={{
                padding: isCompact ? '16px 18px' : viewport === 'mobile' ? '18px 14px' : '24px 22px',
                gap: isCompact ? '12px' : '16px'
              }}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold" style={{ color: mutedText }}>
                <span style={{ color: accent1, fontWeight: 700 }}>{categoryLabel}</span>
                {formattedDate && (
                  <>
                    <span className="opacity-50">·</span>
                    <span>{formattedDate}</span>
                  </>
                )}
              </div>

              <div className="space-y-1.5">
                <h3
                  className="font-extrabold tracking-tight break-words"
                  style={{
                    fontSize: viewport === 'mobile' ? '1.2rem' : '1.5rem',
                    lineHeight: 1.2,
                    color: textColor
                  }}
                >
                  {event.title?.trim() || 'Upcoming Featured Event'}
                </h3>
                {Boolean(event.description?.trim()) && (
                  <p
                    className="text-sm leading-relaxed break-words"
                    style={{ color: mutedText }}
                  >
                    {event.description}
                  </p>
                )}
              </div>

              {remaining.expired ? (
                <div
                  className="rounded-[14px] p-5 text-center"
                  style={{
                    background: cardBg,
                    border: `1px solid ${tileBorder}`,
                    backdropFilter: 'blur(12px)'
                  }}
                >
                  <p className="text-base font-extrabold leading-snug" style={{ color: textColor }}>
                    {event.completionMessage?.trim() || 'The countdown is complete! The event is now live.'}
                  </p>
                </div>
              ) : (
                <div
                  className={`grid gap-2.5 ${
                    viewport === 'mobile' ? 'grid-cols-2' : 'grid-cols-4'
                  }`}
                >
                  {[
                    { label: 'Days', value: remaining.d > 99 ? String(remaining.d) : pad2(remaining.d) },
                    { label: 'Hours', value: pad2(remaining.h) },
                    { label: 'Minutes', value: pad2(remaining.m) },
                    { label: 'Seconds', value: pad2(remaining.s) }
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className="relative flex flex-col items-center justify-center overflow-hidden rounded-[14px] px-2 py-3.5 text-center"
                      style={{
                        background: cardBg,
                        border: `1px solid ${tileBorder}`,
                        backdropFilter: 'blur(12px)'
                      }}
                    >
                      <span
                        className="font-mono font-extrabold tabular-nums tracking-tight"
                        style={{
                          fontSize: viewport === 'mobile' ? '1.65rem' : '2.15rem',
                          lineHeight: 1.05,
                          color: textColor
                        }}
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

              {event.showBranding !== false && (
                <div
                  className="flex items-center justify-between pt-2.5 text-xs"
                  style={{ borderTop: `1px solid ${outerBorder}`, color: mutedText }}
                >
                  <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: textColor }}>
                    <span
                      className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] text-[10px] font-black text-white"
                      style={{ background: gradientCss }}
                    >
                      T
                    </span>
                    {event.brandingText?.trim() || 'Powered by Tonygists'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
