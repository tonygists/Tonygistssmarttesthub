import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PromotionalPopup } from '../types';
import { PromotionalPopupModal } from './PromotionalPopupModal';

export const POPUP_SYNC_CHANNEL = 'sth_promotional_popups_sync';

function getSessionSeenKey(id: string): string {
  return `sth_popup_session_seen_${id}`;
}

function getVisitorSeenKey(id: string): string {
  return `sth_popup_visitor_seen_${id}`;
}

function isDismissedByFrequency(popup: PromotionalPopup): boolean {
  try {
    if (popup.displayFrequency === 'once_per_session') {
      return window.sessionStorage.getItem(getSessionSeenKey(popup.id)) === '1';
    }
    if (popup.displayFrequency === 'once_per_visitor') {
      return window.localStorage.getItem(getVisitorSeenKey(popup.id)) === '1';
    }
  } catch {
    // Ignore storage access restrictions
  }
  return false;
}

function markDismissedByFrequency(popup: PromotionalPopup): void {
  try {
    if (popup.displayFrequency === 'once_per_session') {
      window.sessionStorage.setItem(getSessionSeenKey(popup.id), '1');
    } else if (popup.displayFrequency === 'once_per_visitor') {
      window.localStorage.setItem(getVisitorSeenKey(popup.id), '1');
    }
  } catch {
    // Ignore storage access restrictions
  }
}

export const PublicPromotionalPopup: React.FC = () => {
  const [activePopup, setActivePopup] = useState<PromotionalPopup | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  const delayTimerRef = useRef<number | null>(null);
  const currentPopupIdRef = useRef<string | null>(null);
  const currentVersionRef = useRef<string | null>(null);
  const manuallyClosedThisPageRef = useRef<Set<string>>(new Set());

  const clearPendingDelay = useCallback(() => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  }, []);

  const syncActivePopup = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/popup?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (!data?.success) return;

      const serverPopup: PromotionalPopup | null = data.popup || null;
      if (!serverPopup) {
        clearPendingDelay();
        currentPopupIdRef.current = null;
        currentVersionRef.current = null;
        setActivePopup(null);
        setIsVisible(false);
        return;
      }

      const prevId = currentPopupIdRef.current;
      const prevVersion = currentVersionRef.current;
      const hasNewPopupOrEdit =
        prevId !== serverPopup.id || prevVersion !== serverPopup.updatedAt;

      if (!hasNewPopupOrEdit) {
        return;
      }

      currentPopupIdRef.current = serverPopup.id;
      currentVersionRef.current = serverPopup.updatedAt;

      // If admin edited an existing popup, reset current page manual close flag so updated copy/image can display
      if (prevId === serverPopup.id && prevVersion && prevVersion !== serverPopup.updatedAt) {
        manuallyClosedThisPageRef.current.delete(serverPopup.id);
      }

      setActivePopup(serverPopup);

      if (
        manuallyClosedThisPageRef.current.has(serverPopup.id) ||
        isDismissedByFrequency(serverPopup)
      ) {
        setIsVisible(false);
        return;
      }

      clearPendingDelay();
      const delay = Math.max(0, Number(serverPopup.displayDelay) || 0);
      if (delay === 0) {
        setIsVisible(true);
      } else {
        delayTimerRef.current = window.setTimeout(() => {
          setIsVisible(true);
        }, delay);
      }
    } catch {
      // Non-blocking on public pages
    }
  }, [clearPendingDelay]);

  useEffect(() => {
    let active = true;
    let eventSource: EventSource | null = null;
    let channel: BroadcastChannel | null = null;

    syncActivePopup();

    // 1. Real-time Server-Sent Events stream from Express backend
    if (typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
      try {
        eventSource = new EventSource('/api/public/popup-stream');
        eventSource.addEventListener('popup_update', () => {
          if (active) syncActivePopup();
        });
      } catch {
        // Fallback polling & BroadcastChannel continue to keep sync live
      }
    }

    // 2. Instant cross-tab BroadcastChannel sync when Admin edits in another tab
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(POPUP_SYNC_CHANNEL);
        channel.onmessage = () => {
          if (active) syncActivePopup();
        };
      } catch {
        // Ignore
      }
    }

    // 3. Re-sync on window focus, tab visibility, and lightweight 15s edge fallback polling
    const handleVisibilityOrFocus = () => {
      if (active && document.visibilityState !== 'hidden') {
        syncActivePopup();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const pollInterval = window.setInterval(() => {
      if (active && document.visibilityState !== 'hidden') {
        syncActivePopup();
      }
    }, 15000);

    return () => {
      active = false;
      clearPendingDelay();
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (eventSource) eventSource.close();
      if (channel) channel.close();
    };
  }, [clearPendingDelay, syncActivePopup]);

  const handleClose = useCallback(() => {
    clearPendingDelay();
    setIsVisible(false);
    if (activePopup) {
      manuallyClosedThisPageRef.current.add(activePopup.id);
      markDismissedByFrequency(activePopup);
    }
  }, [activePopup, clearPendingDelay]);

  const handleCtaClick = useCallback(() => {
    if (activePopup) {
      markDismissedByFrequency(activePopup);
    }
  }, [activePopup]);

  if (!activePopup) return null;

  return (
    <PromotionalPopupModal
      popup={activePopup}
      isOpen={isVisible}
      onClose={handleClose}
      onCtaClick={handleCtaClick}
      mode="fullscreen"
    />
  );
};

export default PublicPromotionalPopup;
