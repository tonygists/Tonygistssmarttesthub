import React, { useEffect, useState } from 'react';
import { Globe, Mail, Phone, X } from 'lucide-react';
import type { PopupFontFamily, PromotionalPopup } from '../types';
import { resolvePopupActionHref } from '../utils/popupServerHelpers';

interface PromotionalPopupModalProps {
  popup: PromotionalPopup;
  isOpen: boolean;
  onClose: () => void;
  onCtaClick?: () => void;
  /** 'fullscreen' fixes to viewport + locks page scroll; 'embedded' renders inside an admin preview container */
  mode?: 'fullscreen' | 'embedded';
}

function getFontStack(fontFamily: PopupFontFamily): string {
  switch (fontFamily) {
    case 'Playfair Display':
      return '"Playfair Display", Georgia, Cambria, "Times New Roman", serif';
    case 'DM Sans':
      return '"DM Sans", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    case 'System Sans':
      return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    case 'Plus Jakarta Sans':
    default:
      return '"Plus Jakarta Sans", "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  }
}

function getMonogram(name: string): string {
  const words = String(name || 'Brand').trim().split(/\s+/);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return String(name || 'B').slice(0, 2).toUpperCase();
}

export const PromotionalPopupModal: React.FC<PromotionalPopupModalProps> = ({
  popup,
  isOpen,
  onClose,
  onCtaClick,
  mode = 'fullscreen',
}) => {
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setBannerError(false);
  }, [popup.bannerImage]);

  useEffect(() => {
    setLogoError(false);
  }, [popup.logo]);

  // Body scroll lock & Escape handler in fullscreen public mode
  useEffect(() => {
    if (!isOpen || mode !== 'fullscreen') return;

    const docEl = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = docEl.style.overflow;
    const prevBodyOverflow = body ? body.style.overflow : '';
    const prevBodyPadding = body ? body.style.paddingRight : '';

    const scrollbarWidth = window.innerWidth - docEl.clientWidth;
    docEl.style.overflow = 'hidden';
    if (body) {
      if (scrollbarWidth > 0) {
        body.style.paddingRight = `${scrollbarWidth}px`;
      }
      body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      docEl.style.overflow = prevHtmlOverflow;
      if (body) {
        body.style.overflow = prevBodyOverflow;
        body.style.paddingRight = prevBodyPadding;
      }
    };
  }, [isOpen, mode, onClose]);

  if (!isOpen) return null;

  const actionHref = resolvePopupActionHref(popup.buttonActionType, popup.buttonDestination);
  const ctaTarget =
    popup.buttonActionType === 'WEBSITE' && popup.openInNewTab ? '_blank' : undefined;
  const ctaRel = ctaTarget === '_blank' ? 'noopener noreferrer' : undefined;
  const brandLabel = popup.businessName?.trim() || popup.title?.trim() || '';
  const fontStack = getFontStack(popup.fontFamily || 'Plus Jakarta Sans');

  return (
    <div
      role="dialog"
      aria-modal={mode === 'fullscreen' ? 'true' : undefined}
      aria-label={popup.headline || popup.title || 'Promotional announcement'}
      onClick={onClose}
      style={{ fontFamily: fontStack }}
      className={`${
        mode === 'fullscreen'
          ? 'fixed inset-0 z-[2147480000] p-3 sm:p-6'
          : 'w-full h-full p-3 sm:p-5'
      } bg-slate-950/72 backdrop-blur-[4px] flex items-center justify-center overflow-y-auto animate-fadeIn`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: `${Math.max(320, Math.min(920, Number(popup.maxWidth) || 560))}px`,
          minHeight: Number(popup.minHeight) > 0 ? `${popup.minHeight}px` : undefined,
          backgroundColor: popup.backgroundColor || '#FFFFFF',
          color: popup.textColor || '#0F172A',
          borderRadius: `${Math.max(0, Math.min(40, Number(popup.borderRadius) ?? 18))}px`,
        }}
        className="relative w-full max-h-[calc(100dvh-28px)] overflow-y-auto overflow-x-hidden shadow-[0_28px_64px_-12px_rgba(2,6,23,0.58)] ring-1 ring-slate-900/12 flex flex-col animate-scaleIn"
      >
        {/* Top-Right Circular Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close promotional popup"
          className="absolute top-3.5 right-3.5 z-20 w-10 h-10 min-w-[40px] min-h-[40px] rounded-full border-2 border-white/95 bg-slate-900/80 hover:bg-slate-950 text-white inline-flex items-center justify-center shadow-lg transition-transform duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-orange-500 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Promotional Banner Media */}
        <div className="relative w-full bg-slate-900 shrink-0 overflow-hidden">
          {popup.bannerImage && !bannerError ? (
            <img
              src={popup.bannerImage}
              alt={popup.headline || popup.title || 'Promotional banner'}
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="w-full h-44 sm:h-56 object-cover block"
            />
          ) : (
            <div
              style={{
                background: `linear-gradient(135deg, #0F172A 0%, ${popup.buttonColor || '#DC2626'} 100%)`,
              }}
              className="w-full h-40 sm:h-48 px-6 py-5 flex flex-col justify-end text-white"
            >
              <span className="text-xs font-bold uppercase tracking-widest opacity-80">
                {brandLabel || 'Special Announcement'}
              </span>
              <p className="text-lg font-extrabold leading-snug mt-1 line-clamp-2 m-0">
                {popup.headline || popup.title}
              </p>
            </div>
          )}
        </div>

        {/* Popup Content Body */}
        <div className="p-5 sm:p-7 flex flex-col gap-3.5 text-left flex-1">
          {brandLabel && (
            <div className="inline-flex items-center gap-2.5">
              {popup.logo && !logoError ? (
                <img
                  src={popup.logo}
                  alt={`${brandLabel} logo`}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="w-8 h-8 rounded-lg object-cover border border-slate-900/10 shrink-0"
                />
              ) : (
                <span
                  style={{
                    backgroundColor: popup.buttonColor || '#DC2626',
                    color: popup.buttonTextColor || '#FFFFFF',
                  }}
                  className="w-8 h-8 rounded-lg inline-flex items-center justify-center font-extrabold text-xs tracking-wide shrink-0"
                >
                  {getMonogram(brandLabel)}
                </span>
              )}
              <span className="text-xs font-bold tracking-wider uppercase opacity-75">
                {brandLabel}
              </span>
            </div>
          )}

          <h2
            style={{ textWrap: 'balance' } as React.CSSProperties}
            className="text-xl sm:text-2xl font-extrabold leading-tight tracking-tight m-0"
          >
            {popup.headline || popup.title}
          </h2>

          {popup.description?.trim() && (
            <p className="text-sm sm:text-[15px] leading-relaxed opacity-85 m-0 whitespace-pre-line">
              {popup.description}
            </p>
          )}

          <div className="pt-2 mt-auto">
            <a
              href={actionHref}
              target={ctaTarget}
              rel={ctaRel}
              onClick={() => onCtaClick?.()}
              style={{
                backgroundColor: popup.buttonColor || '#DC2626',
                color: popup.buttonTextColor || '#FFFFFF',
              }}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2 shadow-md hover:brightness-105 active:scale-[0.99] transition-all duration-150 no-underline focus-visible:outline-2 focus-visible:outline-slate-900"
            >
              {popup.buttonActionType === 'EMAIL' && <Mail className="w-4 h-4 shrink-0" />}
              {popup.buttonActionType === 'PHONE' && <Phone className="w-4 h-4 shrink-0" />}
              {popup.buttonActionType === 'WEBSITE' && <Globe className="w-4 h-4 shrink-0" />}
              <span className="truncate">{popup.buttonText || 'Learn More'}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PromotionalPopupModal;
