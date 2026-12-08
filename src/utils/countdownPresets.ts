import { CountdownCategory, CountdownColorPreset, CountdownCustomColors, CountdownPermission } from '../types';

export interface CountdownCategoryInfo {
  id: CountdownCategory;
  label: string;
  defaultTitle: string;
  defaultDescription: string;
  defaultCompletionMessage: string;
  suggestedPreset: CountdownColorPreset;
  computeDefaultTargetDate: () => string;
}

export const COUNTDOWN_PERMISSIONS_LIST: Array<{
  key: CountdownPermission;
  label: string;
  description: string;
}> = [
  { key: 'view', label: 'View', description: 'View countdown events, previews, and embed codes' },
  { key: 'create', label: 'Create', description: 'Create new countdown events and duplicate existing ones' },
  { key: 'edit', label: 'Edit', description: 'Modify event details, themes, images, and domains' },
  { key: 'delete', label: 'Delete', description: 'Permanently delete countdown events' },
  { key: 'publish', label: 'Publish', description: 'Publish, schedule, activate/deactivate, and set default event' },
  { key: 'configure', label: 'Configure', description: 'Manage administrator countdown RBAC permissions' }
];

export const COUNTDOWN_COLOR_PRESETS: Record<
  CountdownColorPreset,
  {
    name: string;
    description: string;
    gradientStops: string[];
    darkColors: Required<CountdownCustomColors>;
    lightColors: Required<CountdownCustomColors>;
  }
> = {
  royal_aurora: {
    name: 'Royal Aurora (Blue · Purple · Pink)',
    description: 'Deep electric indigo flowing into royal violet and vibrant magenta.',
    gradientStops: ['#2563eb', '#7c3aed', '#ec4899', '#f97316'],
    darkColors: {
      backgroundPrimary: '#0f172a',
      backgroundSecondary: '#1e1b4b',
      accentPrimary: '#3b82f6',
      accentSecondary: '#ec4899',
      textColor: '#f8fafc',
      cardBgColor: 'rgba(15, 23, 42, 0.72)'
    },
    lightColors: {
      backgroundPrimary: '#f8fafc',
      backgroundSecondary: '#eef2ff',
      accentPrimary: '#2563eb',
      accentSecondary: '#db2777',
      textColor: '#0f172a',
      cardBgColor: 'rgba(255, 255, 255, 0.88)'
    }
  },
  sunset_gold: {
    name: 'Sunset Gold (Purple · Orange · Gold)',
    description: 'Rich twilight violet warmed by burnt tangerine and radiant amber gold.',
    gradientStops: ['#7c3aed', '#db2777', '#f97316', '#eab308'],
    darkColors: {
      backgroundPrimary: '#181024',
      backgroundSecondary: '#2d142c',
      accentPrimary: '#f97316',
      accentSecondary: '#facc15',
      textColor: '#fffbeb',
      cardBgColor: 'rgba(24, 16, 36, 0.74)'
    },
    lightColors: {
      backgroundPrimary: '#fffbeb',
      backgroundSecondary: '#fff7ed',
      accentPrimary: '#ea580c',
      accentSecondary: '#ca8a04',
      textColor: '#1e1b4b',
      cardBgColor: 'rgba(255, 255, 255, 0.9)'
    }
  },
  crimson_violet: {
    name: 'Crimson Violet (Purple · Pink · Gold)',
    description: 'Bold orchid magenta blended with plum purple and warm champagne gold.',
    gradientStops: ['#6d28d9', '#be185d', '#f43f5e', '#f59e0b'],
    darkColors: {
      backgroundPrimary: '#1a0b1c',
      backgroundSecondary: '#31102f',
      accentPrimary: '#ec4899',
      accentSecondary: '#f59e0b',
      textColor: '#fdf2f8',
      cardBgColor: 'rgba(26, 11, 28, 0.74)'
    },
    lightColors: {
      backgroundPrimary: '#fdf2f8',
      backgroundSecondary: '#faf5ff',
      accentPrimary: '#be185d',
      accentSecondary: '#d97706',
      textColor: '#1f1235',
      cardBgColor: 'rgba(255, 255, 255, 0.9)'
    }
  },
  electric_ocean: {
    name: 'Electric Ocean (Blue · Indigo · Orange)',
    description: 'Crisp cobalt and sapphire paired with energetic coral orange highlights.',
    gradientStops: ['#1d4ed8', '#4f46e5', '#a855f7', '#fb923c'],
    darkColors: {
      backgroundPrimary: '#0b132b',
      backgroundSecondary: '#1c2541',
      accentPrimary: '#38bdf8',
      accentSecondary: '#fb923c',
      textColor: '#f0f9ff',
      cardBgColor: 'rgba(11, 19, 43, 0.75)'
    },
    lightColors: {
      backgroundPrimary: '#f0f9ff',
      backgroundSecondary: '#eef2ff',
      accentPrimary: '#1d4ed8',
      accentSecondary: '#ea580c',
      textColor: '#0f172a',
      cardBgColor: 'rgba(255, 255, 255, 0.9)'
    }
  },
  festive_ember: {
    name: 'Festive Ember (Gold · Orange · Pink · Blue)',
    description: 'Full-spectrum celebration gradient across gold, sunset orange, rose, and royal blue.',
    gradientStops: ['#eab308', '#f97316', '#ec4899', '#3b82f6'],
    darkColors: {
      backgroundPrimary: '#12131f',
      backgroundSecondary: '#24172b',
      accentPrimary: '#f59e0b',
      accentSecondary: '#ec4899',
      textColor: '#ffffff',
      cardBgColor: 'rgba(18, 19, 31, 0.76)'
    },
    lightColors: {
      backgroundPrimary: '#ffffff',
      backgroundSecondary: '#fefce8',
      accentPrimary: '#d97706',
      accentSecondary: '#2563eb',
      textColor: '#0f172a',
      cardBgColor: 'rgba(255, 255, 255, 0.92)'
    }
  },
  custom: {
    name: 'Custom Palette',
    description: 'Full control over background, gradient accent, card surface, and text colors.',
    gradientStops: ['#2563eb', '#9333ea', '#ec4899', '#f59e0b'],
    darkColors: {
      backgroundPrimary: '#0f172a',
      backgroundSecondary: '#1e293b',
      accentPrimary: '#3b82f6',
      accentSecondary: '#f59e0b',
      textColor: '#f8fafc',
      cardBgColor: 'rgba(15, 23, 42, 0.76)'
    },
    lightColors: {
      backgroundPrimary: '#f8fafc',
      backgroundSecondary: '#f1f5f9',
      accentPrimary: '#2563eb',
      accentSecondary: '#f59e0b',
      textColor: '#0f172a',
      cardBgColor: 'rgba(255, 255, 255, 0.9)'
    }
  }
};

function nextOccurrence(monthZeroIndexed: number, day: number, hour = 0, minute = 0): string {
  const now = new Date();
  let year = now.getUTCFullYear();
  let candidate = new Date(Date.UTC(year, monthZeroIndexed, day, hour, minute, 0));
  if (candidate.getTime() <= now.getTime()) {
    year += 1;
    candidate = new Date(Date.UTC(year, monthZeroIndexed, day, hour, minute, 0));
  }
  return candidate.toISOString();
}

function nextEasterSundayIso(): string {
  // Anonymous Gregorian Easter algorithm
  const now = new Date();
  const calc = (y: number) => {
    const a = y % 19;
    const b = Math.floor(y / 100);
    const c = y % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(y, month, day, 8, 0, 0));
  };
  let target = calc(now.getUTCFullYear());
  if (target.getTime() <= now.getTime()) {
    target = calc(now.getUTCFullYear() + 1);
  }
  return target.toISOString();
}

function daysFromNowIso(days: number, hour = 9): string {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

export const COUNTDOWN_CATEGORIES: CountdownCategoryInfo[] = [
  {
    id: 'christmas',
    label: 'Christmas',
    defaultTitle: 'Christmas Celebration Countdown',
    defaultDescription: 'Counting down the moments to joy, fellowship, and the Christmas festivities across the Tonygists community.',
    defaultCompletionMessage: 'Merry Christmas from Tonygists! Wishing you peace, joy, and bright moments.',
    suggestedPreset: 'festive_ember',
    computeDefaultTargetDate: () => nextOccurrence(11, 25, 0, 0)
  },
  {
    id: 'new_year',
    label: 'New Year',
    defaultTitle: 'Happy New Year Countdown',
    defaultDescription: 'Get ready to welcome a brand new year of milestones, learning, and fresh opportunities.',
    defaultCompletionMessage: 'Happy New Year! Welcome to a brand new chapter with Tonygists.',
    suggestedPreset: 'sunset_gold',
    computeDefaultTargetDate: () => nextOccurrence(0, 1, 0, 0)
  },
  {
    id: 'easter',
    label: 'Easter',
    defaultTitle: 'Easter Sunday Celebration',
    defaultDescription: 'Preparing together for Easter Sunday worship, reflection, and community celebration.',
    defaultCompletionMessage: 'Happy Easter! May hope and renewal fill your celebration.',
    suggestedPreset: 'crimson_violet',
    computeDefaultTargetDate: () => nextEasterSundayIso()
  },
  {
    id: 'birthday',
    label: 'Birthdays',
    defaultTitle: 'Birthday Celebration Countdown',
    defaultDescription: 'Join us in counting down to a special birthday celebration filled with gratitude and joy.',
    defaultCompletionMessage: 'Happy Birthday! Wishing you abundant grace, health, and success.',
    suggestedPreset: 'crimson_violet',
    computeDefaultTargetDate: () => daysFromNowIso(14, 0)
  },
  {
    id: 'anniversary',
    label: 'Wedding Anniversaries',
    defaultTitle: 'Wedding Anniversary Milestone',
    defaultDescription: 'Celebrating enduring love, partnership, and a memorable wedding anniversary together.',
    defaultCompletionMessage: 'Happy Wedding Anniversary! Cheers to many more wonderful years ahead.',
    suggestedPreset: 'sunset_gold',
    computeDefaultTargetDate: () => daysFromNowIso(21, 10)
  },
  {
    id: 'church',
    label: 'Church Programmes',
    defaultTitle: 'Annual Church Programme & Convention',
    defaultDescription: 'Countdown to our special worship service, teaching sessions, and fellowship gathering.',
    defaultCompletionMessage: 'Our Church Programme is now LIVE! Welcome and be blessed.',
    suggestedPreset: 'royal_aurora',
    computeDefaultTargetDate: () => daysFromNowIso(10, 8)
  },
  {
    id: 'conference',
    label: 'Conferences',
    defaultTitle: 'Tonygists Digital Innovation Conference',
    defaultDescription: 'Keynote speakers, live workshops, and interactive networking sessions begin soon.',
    defaultCompletionMessage: 'The Conference doors are open! Join the live sessions now.',
    suggestedPreset: 'electric_ocean',
    computeDefaultTargetDate: () => daysFromNowIso(30, 9)
  },
  {
    id: 'product_launch',
    label: 'Product Launches',
    defaultTitle: 'New Platform Release Launch',
    defaultDescription: 'Something powerful is arriving across Tonygists. Stay tuned for the official unveiling.',
    defaultCompletionMessage: 'We have launched! Explore the brand-new release now.',
    suggestedPreset: 'royal_aurora',
    computeDefaultTargetDate: () => daysFromNowIso(7, 12)
  },
  {
    id: 'examination',
    label: 'School Examinations',
    defaultTitle: 'Computer-Based Examination Window',
    defaultDescription: 'Candidates should review their registration details and verify access PINs before testing opens.',
    defaultCompletionMessage: 'The Examination Portal is NOW OPEN. Good luck to all candidates!',
    suggestedPreset: 'electric_ocean',
    computeDefaultTargetDate: () => daysFromNowIso(5, 8)
  },
  {
    id: 'special',
    label: 'Special Occasions',
    defaultTitle: 'Special Occasion Countdown',
    defaultDescription: 'Counting down every second to an unforgettable milestone event.',
    defaultCompletionMessage: 'The big moment has arrived! Thank you for celebrating with us.',
    suggestedPreset: 'festive_ember',
    computeDefaultTargetDate: () => daysFromNowIso(12, 10)
  },
  {
    id: 'custom',
    label: 'Custom Events',
    defaultTitle: 'Upcoming Featured Event',
    defaultDescription: 'Stay updated with the exact time remaining until our scheduled event begins.',
    defaultCompletionMessage: 'The countdown is complete! The event has officially started.',
    suggestedPreset: 'royal_aurora',
    computeDefaultTargetDate: () => daysFromNowIso(14, 12)
  }
];

export const COUNTDOWN_CATEGORY_LABELS: Record<CountdownCategory, string> = COUNTDOWN_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<CountdownCategory, string>
);
