import type {
  PopupActionType,
  PopupDisplayFrequency,
  PopupFontFamily,
  PopupStatus,
  PromotionalPopup,
} from '../types';

const VALID_STATUSES = new Set<PopupStatus>(['published', 'draft', 'disabled', 'expired']);
const VALID_ACTIONS = new Set<PopupActionType>(['WEBSITE', 'EMAIL', 'PHONE']);
const VALID_FREQUENCIES = new Set<PopupDisplayFrequency>([
  'once_per_session',
  'once_per_visitor',
  'every_visit',
]);
const VALID_FONTS = new Set<PopupFontFamily>([
  'Plus Jakarta Sans',
  'DM Sans',
  'Playfair Display',
  'System Sans',
]);

export function sanitizePopupColor(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  return fallback;
}

/**
 * Validates banner & logo image sources:
 * Allows Cloudflare R2 proxy URLs, local `/assets/` or `/uploads/`, HTTPS/HTTP URLs,
 * and safe raster base64 data URIs (PNG/JPEG/WebP/GIF). Rejects SVG/HTML/JS XSS schemes.
 */
export function sanitizePopupImageUrl(raw: unknown): { ok: boolean; value: string; error?: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: '' };

  if (
    s.startsWith('/api/r2/file/') ||
    s.startsWith('/assets/') ||
    s.startsWith('/uploads/') ||
    s.startsWith('/file/')
  ) {
    if (s.includes('..') || /[\s<>'"`]/.test(s)) {
      return { ok: false, value: '', error: 'Image path contains invalid characters.' };
    }
    return { ok: true, value: s };
  }

  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(s)) {
    if (s.length > 2_500_000) {
      return { ok: false, value: '', error: 'Uploaded image exceeds 1.8 MB limit.' };
    }
    return { ok: true, value: s };
  }

  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return { ok: true, value: parsed.toString() };
      }
    } catch {
      return { ok: false, value: '', error: 'Please provide a valid http(s) image URL.' };
    }
  }

  return {
    ok: false,
    value: '',
    error: 'Image must be an uploaded PNG/JPG/WebP/GIF file or a valid https:// image URL.',
  };
}

export function validatePopupDestination(
  actionType: PopupActionType,
  rawDestination: unknown
): { ok: boolean; normalized: string; error?: string } {
  const val = String(rawDestination ?? '').trim();
  if (!val) {
    return { ok: false, normalized: '', error: 'CTA destination is required.' };
  }

  if (actionType === 'EMAIL') {
    const email = val.replace(/^mailto:/i, '').trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)) {
      return { ok: false, normalized: '', error: 'Please enter a valid email address (e.g. offers@hotel.com).' };
    }
    return { ok: true, normalized: email };
  }

  if (actionType === 'PHONE') {
    const clean = val.replace(/^tel:/i, '').trim();
    const digitsOnly = clean.replace(/[^\d+]/g, '');
    if (!/^\+?\d{6,18}$/.test(digitsOnly)) {
      return {
        ok: false,
        normalized: '',
        error: 'Please enter a valid phone number (6 to 18 digits, optional leading +).',
      };
    }
    return { ok: true, normalized: clean };
  }

  // WEBSITE
  if (/^(javascript|data|vbscript|file):/i.test(val)) {
    return { ok: false, normalized: '', error: 'Unsupported URL scheme.' };
  }
  if (val.startsWith('/') && !val.startsWith('//')) {
    return { ok: true, normalized: val };
  }
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(val) ? val : `https://${val}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, normalized: '', error: 'Website URL must use http:// or https://.' };
    }
    return { ok: true, normalized: parsed.toString() };
  } catch {
    return { ok: false, normalized: '', error: 'Please enter a valid destination website URL.' };
  }
}

export function resolvePopupActionHref(actionType: PopupActionType, destination: string): string {
  const val = String(destination || '').trim();
  if (actionType === 'EMAIL') {
    return `mailto:${val.replace(/^mailto:/i, '').trim()}`;
  }
  if (actionType === 'PHONE') {
    const digits = val.replace(/^tel:/i, '').replace(/[^\d+]/g, '');
    return `tel:${digits || val}`;
  }
  if (!val) return '#';
  if (val.startsWith('/')) return val;
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
}

export function resolveEffectivePopupStatus(popup: PromotionalPopup, nowMs = Date.now()): PopupStatus {
  if (!popup.isEnabled || popup.popupStatus === 'disabled') {
    return 'disabled';
  }
  if (popup.endDate) {
    const endMs = Date.parse(popup.endDate);
    if (!Number.isNaN(endMs) && endMs <= nowMs) {
      return 'expired';
    }
  }
  if (popup.popupStatus === 'published') return 'published';
  if (popup.popupStatus === 'expired') return 'expired';
  return 'draft';
}

export function isPopupPubliclyVisible(popup: PromotionalPopup | null | undefined, nowMs = Date.now()): boolean {
  if (!popup || !popup.isEnabled) return false;
  if (popup.popupStatus !== 'published') return false;

  if (popup.startDate) {
    const startMs = Date.parse(popup.startDate);
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return false;
    }
  }

  if (popup.endDate) {
    const endMs = Date.parse(popup.endDate);
    if (!Number.isNaN(endMs) && endMs <= nowMs) {
      return false;
    }
  }

  return true;
}

export function selectActivePublicPopup(
  popups: PromotionalPopup[],
  nowMs = Date.now()
): PromotionalPopup | null {
  const visible = popups.filter((p) => isPopupPubliclyVisible(p, nowMs));
  if (visible.length === 0) return null;
  visible.sort((a, b) => {
    const prioDiff = Number(b.priority || 0) - Number(a.priority || 0);
    if (prioDiff !== 0) return prioDiff;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
  return visible[0] || null;
}

export function sanitizePublicPopup(popup: PromotionalPopup) {
  return {
    id: popup.id,
    title: popup.title,
    businessName: popup.businessName || '',
    headline: popup.headline,
    description: popup.description || '',
    bannerImage: popup.bannerImage || '',
    logo: popup.logo || '',
    buttonText: popup.buttonText || 'Learn More',
    buttonActionType: popup.buttonActionType,
    buttonDestination: popup.buttonDestination,
    displayDelay: Math.max(0, Number(popup.displayDelay) || 0),
    displayFrequency: popup.displayFrequency || 'once_per_session',
    startDate: popup.startDate || '',
    endDate: popup.endDate || '',
    backgroundColor: popup.backgroundColor || '#FFFFFF',
    buttonColor: popup.buttonColor || '#DC2626',
    buttonTextColor: popup.buttonTextColor || '#FFFFFF',
    textColor: popup.textColor || '#0F172A',
    fontFamily: popup.fontFamily || 'Plus Jakarta Sans',
    maxWidth: Math.max(320, Math.min(920, Number(popup.maxWidth) || 560)),
    minHeight: Math.max(0, Math.min(760, Number(popup.minHeight) || 0)),
    borderRadius: Math.max(0, Math.min(40, Number(popup.borderRadius) ?? 18)),
    openInNewTab: popup.openInNewTab !== false,
    priority: Number(popup.priority || 0),
    updatedAt: popup.updatedAt,
  };
}

export function validateAndBuildPopup(
  body: any,
  existing: PromotionalPopup | null,
  actorEmail: string
): { ok: true; popup: PromotionalPopup; error?: undefined } | { ok: false; error: string; popup?: undefined } {
  const title = String(body?.title ?? existing?.title ?? '').trim().slice(0, 140);
  if (!title) {
    return { ok: false, error: 'Popup name / title is required.' };
  }

  const businessName = String(body?.businessName ?? existing?.businessName ?? '').trim().slice(0, 120);
  const headline = String(body?.headline ?? existing?.headline ?? '').trim().slice(0, 200);
  if (!headline) {
    return { ok: false, error: 'Promotional headline is required.' };
  }

  const description = String(body?.description ?? existing?.description ?? '').trim().slice(0, 800);

  const bannerCheck = sanitizePopupImageUrl(
    body?.bannerImage !== undefined ? body.bannerImage : existing?.bannerImage
  );
  if (!bannerCheck.ok) {
    return { ok: false, error: `Banner image: ${bannerCheck.error}` };
  }

  const logoCheck = sanitizePopupImageUrl(body?.logo !== undefined ? body.logo : existing?.logo);
  if (!logoCheck.ok) {
    return { ok: false, error: `Logo image: ${logoCheck.error}` };
  }

  const buttonText = String(body?.buttonText ?? existing?.buttonText ?? 'Claim Offer').trim().slice(0, 80) || 'Claim Offer';
  const rawAction = String(body?.buttonActionType ?? existing?.buttonActionType ?? 'WEBSITE').toUpperCase() as PopupActionType;
  const buttonActionType: PopupActionType = VALID_ACTIONS.has(rawAction) ? rawAction : 'WEBSITE';

  const destCheck = validatePopupDestination(
    buttonActionType,
    body?.buttonDestination !== undefined ? body.buttonDestination : existing?.buttonDestination
  );
  if (!destCheck.ok) {
    return { ok: false, error: destCheck.error || 'Invalid CTA destination.' };
  }

  let rawStatus = String(body?.popupStatus ?? existing?.popupStatus ?? 'draft').toLowerCase() as PopupStatus;
  if (!VALID_STATUSES.has(rawStatus)) rawStatus = 'draft';

  const isEnabled =
    body?.isEnabled !== undefined
      ? Boolean(body.isEnabled)
      : rawStatus === 'disabled'
        ? false
        : existing
          ? Boolean(existing.isEnabled)
          : true;

  const rawFreq = String(body?.displayFrequency ?? existing?.displayFrequency ?? 'once_per_session') as PopupDisplayFrequency;
  const displayFrequency: PopupDisplayFrequency = VALID_FREQUENCIES.has(rawFreq)
    ? rawFreq
    : 'once_per_session';

  const rawFont = String(body?.fontFamily ?? existing?.fontFamily ?? 'Plus Jakarta Sans') as PopupFontFamily;
  const fontFamily: PopupFontFamily = VALID_FONTS.has(rawFont) ? rawFont : 'Plus Jakarta Sans';

  const rawStartDate = body?.startDate !== undefined ? String(body.startDate || '').trim() : (existing?.startDate || '');
  let startDate = '';
  if (rawStartDate) {
    const parsedStart = new Date(rawStartDate);
    if (Number.isNaN(parsedStart.getTime())) {
      return { ok: false, error: 'Start date is invalid.' };
    }
    startDate = parsedStart.toISOString();
  }

  const rawEndDate = body?.endDate !== undefined ? String(body.endDate || '').trim() : (existing?.endDate || '');
  let endDate = '';
  if (rawEndDate) {
    const parsedEnd = new Date(rawEndDate);
    if (Number.isNaN(parsedEnd.getTime())) {
      return { ok: false, error: 'Expiration date is invalid.' };
    }
    endDate = parsedEnd.toISOString();
  }

  if (startDate && endDate && Date.parse(endDate) <= Date.parse(startDate)) {
    return { ok: false, error: 'Expiration date must be after the start date.' };
  }

  const displayDelay = Math.max(
    0,
    Math.min(60000, Math.round(Number(body?.displayDelay ?? existing?.displayDelay ?? 1500) || 0))
  );
  const maxWidth = Math.max(
    320,
    Math.min(920, Math.round(Number(body?.maxWidth ?? existing?.maxWidth ?? 560) || 560))
  );
  const minHeight = Math.max(
    0,
    Math.min(760, Math.round(Number(body?.minHeight ?? existing?.minHeight ?? 0) || 0))
  );
  const borderRadius = Math.max(
    0,
    Math.min(40, Math.round(Number(body?.borderRadius ?? existing?.borderRadius ?? 18) ?? 18))
  );
  const priority = Math.max(
    -100,
    Math.min(1000, Math.round(Number(body?.priority ?? existing?.priority ?? 0) || 0))
  );

  const backgroundColor = sanitizePopupColor(
    body?.backgroundColor !== undefined ? body.backgroundColor : existing?.backgroundColor,
    '#FFFFFF'
  );
  const buttonColor = sanitizePopupColor(
    body?.buttonColor !== undefined ? body.buttonColor : existing?.buttonColor,
    '#DC2626'
  );
  const buttonTextColor = sanitizePopupColor(
    body?.buttonTextColor !== undefined ? body.buttonTextColor : existing?.buttonTextColor,
    '#FFFFFF'
  );
  const textColor = sanitizePopupColor(
    body?.textColor !== undefined ? body.textColor : existing?.textColor,
    '#0F172A'
  );

  const openInNewTab =
    body?.openInNewTab !== undefined
      ? Boolean(body.openInNewTab)
      : existing
        ? existing.openInNewTab !== false
        : true;

  const now = new Date().toISOString();
  const cleanId = String(body?.id || existing?.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);

  const id = cleanId || `popup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    ok: true,
    popup: {
      id,
      title,
      businessName,
      headline,
      description,
      bannerImage: bannerCheck.value,
      logo: logoCheck.value,
      buttonText,
      buttonActionType,
      buttonDestination: destCheck.normalized,
      popupStatus: rawStatus,
      isEnabled,
      displayDelay,
      displayFrequency,
      startDate,
      endDate,
      backgroundColor,
      buttonColor,
      buttonTextColor,
      textColor,
      fontFamily,
      maxWidth,
      minHeight,
      borderRadius,
      openInNewTab,
      priority,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      createdBy: existing?.createdBy || actorEmail,
      updatedBy: actorEmail,
    },
  };
}
