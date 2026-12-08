import type {
  CountdownCategory,
  CountdownColorPreset,
  CountdownCustomColors,
  CountdownEvent,
  CountdownLayoutStyle,
  CountdownPermission,
  CountdownStatus,
  CountdownThemeMode
} from '../types';

export const ALL_COUNTDOWN_PERMISSIONS: CountdownPermission[] = [
  'view',
  'create',
  'edit',
  'delete',
  'publish',
  'configure'
];

export const DEFAULT_STANDARD_ADMIN_PERMISSIONS: CountdownPermission[] = [
  'view',
  'create',
  'edit',
  'publish'
];

const VALID_CATEGORIES = new Set<CountdownCategory>([
  'christmas',
  'new_year',
  'easter',
  'birthday',
  'anniversary',
  'church',
  'conference',
  'product_launch',
  'examination',
  'special',
  'custom'
]);

const VALID_PRESETS = new Set<CountdownColorPreset>([
  'royal_aurora',
  'sunset_gold',
  'crimson_violet',
  'electric_ocean',
  'festive_ember',
  'custom'
]);

const VALID_STATUSES = new Set<CountdownStatus>([
  'draft',
  'published',
  'scheduled',
  'archived'
]);

const VALID_LAYOUTS = new Set<CountdownLayoutStyle>([
  'hero_banner',
  'compact_bar',
  'floating_card'
]);

export function sanitizeHexOrCssColor(raw: unknown, fallback = ''): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
  return fallback;
}

export function sanitizeSafeImageOrLinkUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/') || s.startsWith('/file/') || s.startsWith('/uploads/')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(s) && s.length <= 600_000) {
    return s;
  }
  return '';
}

export function sanitizeTargetDomains(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(/[\n,;]+/)
    : [];
  const cleaned: string[] = [];
  for (const item of arr) {
    let d = String(item || '').trim().toLowerCase();
    if (!d) continue;
    if (d === '*' || d === 'all') {
      return ['*'];
    }
    d = d.replace(/^https?:\/\//, '').split('/')[0].split(':')[0].trim();
    if (/^(\*\.)?[a-z0-9.-]+$/.test(d) && !cleaned.includes(d)) {
      cleaned.push(d);
    }
  }
  return cleaned.length > 0 ? cleaned : ['*'];
}

export function normalizeHostname(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .trim();
}

export function matchesTargetDomains(targetDomains: string[] | undefined, requestHostRaw: string): boolean {
  const domains = Array.isArray(targetDomains) && targetDomains.length > 0 ? targetDomains : ['*'];
  if (domains.includes('*')) return true;

  const host = normalizeHostname(requestHostRaw);
  if (!host) return false;

  // Always allow platform host & preview environments
  if (
    host === 'sth.tonygists.name.ng' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  ) {
    return true;
  }

  for (const pattern of domains) {
    const p = normalizeHostname(pattern);
    if (!p) continue;
    if (p === '*') return true;
    if (p === host) return true;
    if (p.startsWith('*.')) {
      const rootDomain = p.slice(2);
      if (host === rootDomain || host.endsWith('.' + rootDomain)) {
        return true;
      }
    }
  }
  return false;
}

export function isCountdownPubliclyVisible(ev: CountdownEvent, nowMs = Date.now()): boolean {
  if (!ev || !ev.isActive) return false;
  if (ev.status === 'published') return true;
  if (ev.status === 'scheduled') {
    if (!ev.publishAt) return true;
    const pubMs = Date.parse(ev.publishAt);
    return !Number.isNaN(pubMs) && pubMs <= nowMs;
  }
  return false;
}

export function sanitizePublicCountdown(ev: CountdownEvent) {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description || '',
    category: ev.category || 'custom',
    targetDate: ev.targetDate,
    timezone: ev.timezone || 'UTC',
    completionMessage: ev.completionMessage || 'The countdown is complete!',
    backgroundImageUrl: sanitizeSafeImageOrLinkUrl(ev.backgroundImageUrl || ''),
    theme: ev.theme === 'light' ? 'light' : 'dark',
    colorPreset: ev.colorPreset || 'royal_aurora',
    customColors: ev.customColors || {},
    showBranding: ev.showBranding !== false,
    brandingText: ev.brandingText || 'Powered by Tonygists',
    brandingUrl: sanitizeSafeImageOrLinkUrl(ev.brandingUrl || 'https://sth.tonygists.name.ng') || 'https://sth.tonygists.name.ng',
    layoutStyle: ev.layoutStyle || 'hero_banner',
    isDefault: Boolean(ev.isDefault),
    updatedAt: ev.updatedAt
  };
}

export function validateAndBuildCountdownEvent(
  body: any,
  existing: CountdownEvent | null,
  actorEmail: string,
  canPublish: boolean
): { ok: true; event: CountdownEvent; error?: undefined } | { ok: false; error: string; event?: undefined } {
  const title = String(body?.title ?? existing?.title ?? '').trim().slice(0, 160);
  if (!title) {
    return { ok: false, error: 'Event title is required.' };
  }

  const description = String(body?.description ?? existing?.description ?? '').trim().slice(0, 600);
  const rawCategory = String(body?.category ?? existing?.category ?? 'custom').trim() as CountdownCategory;
  const category: CountdownCategory = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'custom';

  const rawTargetDate = String(body?.targetDate ?? existing?.targetDate ?? '').trim();
  const parsedTarget = rawTargetDate ? new Date(rawTargetDate) : null;
  if (!parsedTarget || Number.isNaN(parsedTarget.getTime())) {
    return { ok: false, error: 'A valid target date and time is required.' };
  }

  const timezone = String(body?.timezone ?? existing?.timezone ?? 'UTC').trim().slice(0, 64) || 'UTC';
  const completionMessage = String(
    body?.completionMessage ?? existing?.completionMessage ?? 'The countdown is complete! The event is now live.'
  )
    .trim()
    .slice(0, 400);

  const backgroundImageUrl = sanitizeSafeImageOrLinkUrl(
    body?.backgroundImageUrl !== undefined ? body.backgroundImageUrl : existing?.backgroundImageUrl
  );

  const rawTheme = String(body?.theme ?? existing?.theme ?? 'dark').trim().toLowerCase();
  const theme: CountdownThemeMode = rawTheme === 'light' ? 'light' : 'dark';

  const rawPreset = String(body?.colorPreset ?? existing?.colorPreset ?? 'royal_aurora').trim() as CountdownColorPreset;
  const colorPreset: CountdownColorPreset = VALID_PRESETS.has(rawPreset) ? rawPreset : 'royal_aurora';

  const rawCustom = body?.customColors ?? existing?.customColors ?? {};
  const customColors: CountdownCustomColors = {
    backgroundPrimary: sanitizeHexOrCssColor(rawCustom.backgroundPrimary, ''),
    backgroundSecondary: sanitizeHexOrCssColor(rawCustom.backgroundSecondary, ''),
    accentPrimary: sanitizeHexOrCssColor(rawCustom.accentPrimary, ''),
    accentSecondary: sanitizeHexOrCssColor(rawCustom.accentSecondary, ''),
    textColor: sanitizeHexOrCssColor(rawCustom.textColor, ''),
    cardBgColor: sanitizeHexOrCssColor(rawCustom.cardBgColor, '')
  };

  const showBranding = body?.showBranding !== undefined ? Boolean(body.showBranding) : (existing ? existing.showBranding !== false : true);
  const brandingText = String(body?.brandingText ?? existing?.brandingText ?? 'Powered by Tonygists').trim().slice(0, 80) || 'Powered by Tonygists';
  const brandingUrl = sanitizeSafeImageOrLinkUrl(body?.brandingUrl ?? existing?.brandingUrl ?? 'https://sth.tonygists.name.ng') || 'https://sth.tonygists.name.ng';

  const rawLayout = String(body?.layoutStyle ?? existing?.layoutStyle ?? 'hero_banner').trim() as CountdownLayoutStyle;
  const layoutStyle: CountdownLayoutStyle = VALID_LAYOUTS.has(rawLayout) ? rawLayout : 'hero_banner';

  let status = String(body?.status ?? existing?.status ?? 'draft').trim() as CountdownStatus;
  if (!VALID_STATUSES.has(status)) status = 'draft';

  let isActive = body?.isActive !== undefined ? Boolean(body.isActive) : Boolean(existing?.isActive);
  let isDefault = body?.isDefault !== undefined ? Boolean(body.isDefault) : Boolean(existing?.isDefault);

  const rawPublishAt = body?.publishAt !== undefined ? String(body.publishAt || '').trim() : (existing?.publishAt || '');
  let publishAt = '';
  if (rawPublishAt) {
    const pubDate = new Date(rawPublishAt);
    if (Number.isNaN(pubDate.getTime())) {
      return { ok: false, error: 'Scheduled publication date/time is invalid.' };
    }
    publishAt = pubDate.toISOString();
  }
  if (status === 'scheduled' && !publishAt) {
    return { ok: false, error: 'Please choose a publication date and time for a scheduled countdown.' };
  }

  // Enforce publish permission if caller tries to publish/schedule/activate/setDefault
  const wantsPublishChange =
    (!existing && (status === 'published' || status === 'scheduled' || isActive || isDefault)) ||
    (existing &&
      (status !== existing.status && (status === 'published' || status === 'scheduled') ||
        isActive !== existing.isActive ||
        isDefault !== existing.isDefault));

  if (wantsPublishChange && !canPublish) {
    if (!existing) {
      status = 'draft';
      isActive = false;
      isDefault = false;
    } else {
      return { ok: false, error: 'Publish permission is required to change activation, schedule, or default status.' };
    }
  }

  const targetDomains = sanitizeTargetDomains(
    body?.targetDomains !== undefined ? body.targetDomains : existing?.targetDomains
  );

  const now = new Date().toISOString();
  const rawId = String(body?.id || existing?.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);

  const id = rawId || `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    ok: true,
    event: {
      id,
      title,
      description,
      category,
      targetDate: parsedTarget.toISOString(),
      timezone,
      completionMessage,
      backgroundImageUrl,
      theme,
      colorPreset,
      customColors,
      showBranding,
      brandingText,
      brandingUrl,
      status,
      isActive,
      isDefault,
      publishAt,
      targetDomains,
      layoutStyle,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      createdBy: existing?.createdBy || actorEmail,
      updatedBy: actorEmail
    }
  };
}

export function resolveAdminCountdownPermissions(
  authCtx: { uid: string; email: string; isSuperAdmin: boolean; isAdmin: boolean; permissions?: string[] } | null,
  permsMap: Record<string, CountdownPermission[]>
): CountdownPermission[] {
  if (!authCtx || !authCtx.isAdmin) return [];
  if (authCtx.isSuperAdmin || authCtx.email.toLowerCase().trim() === 'tonygists@gmail.com') {
    return [...ALL_COUNTDOWN_PERMISSIONS];
  }
  const emailKey = authCtx.email.toLowerCase().trim();
  const explicit = permsMap[emailKey] || permsMap[authCtx.uid];
  if (Array.isArray(explicit)) {
    return explicit.filter((p) => ALL_COUNTDOWN_PERMISSIONS.includes(p));
  }
  // Check user's general permissions array if prefixed with countdown:
  if (Array.isArray(authCtx.permissions)) {
    const mapped = authCtx.permissions
      .filter((p) => String(p).startsWith('countdown:'))
      .map((p) => String(p).slice('countdown:'.length) as CountdownPermission)
      .filter((p) => ALL_COUNTDOWN_PERMISSIONS.includes(p));
    if (mapped.length > 0) return mapped;
  }
  return [...DEFAULT_STANDARD_ADMIN_PERMISSIONS];
}

export function selectPublicDefaultCountdown(
  events: CountdownEvent[],
  hostRaw: string,
  nowMs = Date.now()
): CountdownEvent | null {
  const visible = events.filter((ev) => isCountdownPubliclyVisible(ev, nowMs));
  const domainMatches = visible.filter((ev) => matchesTargetDomains(ev.targetDomains, hostRaw));
  if (domainMatches.length === 0) return null;

  const normHost = normalizeHostname(hostRaw);
  // Prefer an event explicitly targeting this exact host/subdomain over a wildcard default
  if (normHost) {
    const specificMatch = domainMatches.find(
      (ev) => !ev.targetDomains.includes('*') && matchesTargetDomains(ev.targetDomains, normHost)
    );
    if (specificMatch) return specificMatch;
  }

  return domainMatches.find((ev) => ev.isDefault) || domainMatches[0] || null;
}
