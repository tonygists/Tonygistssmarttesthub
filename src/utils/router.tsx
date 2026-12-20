import React from 'react';
import { ExternalLink } from 'lucide-react';

export interface RouteInfo {
  portal: 'admin' | 'student' | 'staff' | 'classroom' | 'public' | 'not_found';
  section: string;
  id?: string;
  subSection?: string;
  path: string;
}

const PUBLIC_SEO_PATHS = new Set([
  '/',
  '/cbt-practice',
  '/practical-exams',
  '/nigerian-exams',
  '/online-exams',
  '/faq',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms'
]);

/**
 * Parses current window.location.pathname into structured portal route info.
 */
export function parseRoute(pathname: string = window.location.pathname): RouteInfo {
  const rawPath = (pathname || '').split('?')[0].split('#')[0];
  const cleanPath = rawPath.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean).map(seg => {
    try {
      return decodeURIComponent(seg.trim());
    } catch {
      return seg.trim();
    }
  });

  if (segments[0] === 'classroom') {
    const id = segments[1] || undefined; // e.g. cls_k0xlk2a or CLS-9844
    return { portal: 'classroom', section: 'join', id, path: cleanPath };
  }

  if (segments[0] === 'admin') {
    const section = segments[1] || 'dashboard';
    const id = segments[2];
    const subSection = segments[3];
    return { portal: 'admin', section, id, subSection, path: cleanPath };
  }

  if (segments[0] === 'student') {
    const section = segments[1] || 'dashboard';
    const id = segments[2];
    const subSection = segments[3];
    return { portal: 'student', section, id, subSection, path: cleanPath };
  }

  if (segments[0] === 'staff') {
    const section = segments[1] || 'dashboard';
    const id = segments[2];
    const subSection = segments[3];
    return { portal: 'staff', section, id, subSection, path: cleanPath };
  }

  if (PUBLIC_SEO_PATHS.has(cleanPath)) {
    const section = cleanPath === '/' ? 'home' : cleanPath.slice(1);
    return { portal: 'public', section, path: cleanPath };
  }

  return { portal: 'not_found', section: '404', path: cleanPath };
}

/**
 * Imperatively navigates to a target URL path and triggers popstate event
 * so all listening React components update state without a full page reload.
 */
export function navigateTo(path: string, options?: { replace?: boolean }) {
  if (options?.replace) {
    window.history.replaceState({}, '', path);
  } else {
    window.history.pushState({}, '', path);
  }
  window.dispatchEvent(new Event('popstate'));
}

/**
 * Returns full absolute URL for a given relative route path.
 */
export function getAbsoluteUrl(path: string): string {
  const origin = window.location.origin;
  const formatted = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${formatted}`;
}

interface OpenInNewTabLinkProps {
  to: string;
  label?: string;
  className?: string;
  iconOnly?: boolean;
  size?: 'xs' | 'sm' | 'md';
}

/**
 * Standard accessible link component with target="_blank" and rel="noopener noreferrer".
 * Supports right-click, long-press, copy link, and direct click to open in a new browser tab.
 */
export const OpenInNewTabLink: React.FC<OpenInNewTabLinkProps> = ({
  to,
  label = 'Open in New Tab',
  className = '',
  iconOnly = false,
  size = 'sm'
}) => {
  const href = getAbsoluteUrl(to);

  const sizeClasses = {
    xs: 'px-1.5 py-0.5 text-[10px]',
    sm: 'px-2 py-1 text-xs',
    md: 'px-3 py-1.5 text-xs'
  }[size];

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center gap-1.5 font-bold text-amber-700 bg-amber-500/10 hover:bg-amber-500/20 hover:text-amber-900 border border-amber-500/30 rounded-lg transition-all shadow-2xs group cursor-pointer ${sizeClasses} ${className}`}
      title={`Open ${to} in a new tab`}
    >
      <ExternalLink className="h-3.5 w-3.5 text-amber-600 group-hover:scale-110 transition-transform flex-shrink-0" />
      {!iconOnly && <span>↗ {label}</span>}
    </a>
  );
};
