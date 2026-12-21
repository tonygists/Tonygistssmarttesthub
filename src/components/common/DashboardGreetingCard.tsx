import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import { buildGreetingTimeSnapshot, extractFirstName } from '../../utils/greetingTime';

interface DashboardGreetingCardProps {
  /** Authenticated user's full name from the existing profile/auth state */
  userName?: string | null;
  /** Graceful fallback label when profile name is empty (e.g. "Admin", "Staff", "Student") */
  fallbackName?: string;
  /** Optional contextual subtitle displayed below the card metadata */
  subtitle?: string;
  /** Optional id for DOM inspection / automated verification */
  id?: string;
  className?: string;
}

/**
 * Isolated live dashboard greeting, full date, digital clock, and timezone card.
 * Completely independent from examination countdown timers so ticking every second
 * never causes parent dashboards or active exam sessions to re-render.
 */
export const DashboardGreetingCard: React.FC<DashboardGreetingCardProps> = ({
  userName,
  fallbackName = '',
  subtitle,
  id = 'sth-dashboard-greeting-card',
  className = ''
}) => {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const firstName = useMemo(
    () => extractFirstName(userName, fallbackName),
    [userName, fallbackName]
  );

  const snapshot = useMemo(() => {
    if (!now) return null;
    return buildGreetingTimeSnapshot(now);
  }, [now]);

  const greetingText = snapshot
    ? firstName
      ? `${snapshot.greeting}, ${firstName}`
      : snapshot.greeting
    : firstName
      ? `Welcome, ${firstName}`
      : 'Welcome';

  return (
    <section
      id={id}
      aria-label="Personalised greeting and live local clock"
      className={`bg-white rounded-2xl border border-slate-200/80 shadow-sm px-5 py-4 sm:px-6 sm:py-5 transition-shadow hover:shadow-md ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
            {greetingText}
          </h2>
          <p className="text-xs sm:text-sm font-medium text-slate-500">
            {snapshot ? snapshot.fullDate : '\u00A0'}
          </p>
          {subtitle && (
            <p className="text-xs text-slate-400 pt-0.5 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0 bg-violet-50/70 border border-violet-200/70 rounded-xl px-3.5 py-2.5">
          <Clock
            className="w-4 h-4 sm:w-5 sm:h-5 text-violet-700 shrink-0"
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <time
              dateTime={now ? now.toISOString() : undefined}
              className="text-base sm:text-lg font-extrabold text-violet-900 tabular-nums tracking-tight"
              aria-live="off"
            >
              {snapshot ? snapshot.timeText : '--:--:-- --'}
            </time>
            <span
              className="text-xs font-semibold text-slate-500 whitespace-nowrap"
              title={snapshot ? `Detected timezone: ${snapshot.ianaTimeZone}` : undefined}
            >
              {snapshot ? snapshot.timezoneDisplay : ''}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default DashboardGreetingCard;
