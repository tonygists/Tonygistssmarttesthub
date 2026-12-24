import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mail,
  Megaphone,
  Monitor,
  PauseCircle,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  PopupActionType,
  PopupDisplayFrequency,
  PopupFontFamily,
  PopupStatus,
  PromotionalPopup,
} from '../../types';
import { getCurrentUserToken } from '../../services/r2-client';
import { compressAndFormatImage } from '../../utils/imageCompressor';
import { PromotionalPopupModal } from '../PromotionalPopupModal';
import { POPUP_SYNC_CHANNEL } from '../PublicPromotionalPopup';
import { resolveEffectivePopupStatus } from '../../utils/popupServerHelpers';

interface PopupManagerProps {
  adminUser: { uid?: string; email: string; name: string };
}

type StatusFilter = 'all' | PopupStatus;
type EditorSubTab = 'content' | 'design' | 'behavior';

const PRESET_TEMPLATES: Array<{
  label: string;
  draft: Partial<PromotionalPopup>;
}> = [
  {
    label: 'Holiday Hospitality Promo',
    draft: {
      title: 'Christmas Seasonal Offer',
      businessName: 'Azure Crest Hospitality',
      headline: 'Celebrate the Season with 30% Off Direct Suite Bookings',
      description:
        'Book your festive getaway or year-end executive stay directly on our portal and enjoy complimentary breakfast plus priority digital check-in.',
      bannerImage: '/assets/promo-christmas-banner.jpg',
      buttonText: 'Claim 30% Holiday Offer',
      buttonActionType: 'WEBSITE',
      buttonDestination: 'https://sth.tonygists.name.ng',
      backgroundColor: '#FFFFFF',
      buttonColor: '#B91C1C',
      buttonTextColor: '#FFFFFF',
      textColor: '#0F172A',
      fontFamily: 'Plus Jakarta Sans',
      maxWidth: 560,
      minHeight: 0,
      borderRadius: 18,
      displayDelay: 1500,
      displayFrequency: 'once_per_session',
    },
  },
  {
    label: 'Resort Direct Booking',
    draft: {
      title: 'Direct Booking Advantage',
      businessName: 'Palm Horizon Suites',
      headline: 'Save 25% + Free Airport Transfer When You Book Direct',
      description:
        'Skip third-party booking commissions. Speak directly with our concierge desk or reserve online in under 60 seconds.',
      bannerImage: '/assets/promo-hospitality-banner.jpg',
      buttonText: 'Reserve Direct Now',
      buttonActionType: 'WEBSITE',
      buttonDestination: 'https://sth.tonygists.name.ng',
      backgroundColor: '#FFFFFF',
      buttonColor: '#EA580C',
      buttonTextColor: '#FFFFFF',
      textColor: '#0F172A',
      fontFamily: 'DM Sans',
      maxWidth: 540,
      minHeight: 0,
      borderRadius: 16,
      displayDelay: 2000,
      displayFrequency: 'once_per_visitor',
    },
  },
];

function createEmptyPopupDraft(): Partial<PromotionalPopup> {
  return {
    title: '',
    businessName: '',
    headline: '',
    description: '',
    bannerImage: '/assets/promo-christmas-banner.jpg',
    logo: '',
    buttonText: 'Learn More',
    buttonActionType: 'WEBSITE',
    buttonDestination: 'https://',
    popupStatus: 'draft',
    isEnabled: true,
    displayDelay: 1500,
    displayFrequency: 'once_per_session',
    startDate: '',
    endDate: '',
    backgroundColor: '#FFFFFF',
    buttonColor: '#DC2626',
    buttonTextColor: '#FFFFFF',
    textColor: '#0F172A',
    fontFamily: 'Plus Jakarta Sans',
    maxWidth: 560,
    minHeight: 0,
    borderRadius: 18,
    openInNewTab: true,
    priority: 10,
  };
}

function toDateTimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocal(val: string): string {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}

function formatReadableDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function notifyPublicPopupTabs() {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(POPUP_SYNC_CHANNEL);
      ch.postMessage({ type: 'popup:updated', timestamp: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore
  }
}

export const PopupManager: React.FC<PopupManagerProps> = ({ adminUser }) => {
  const [popups, setPopups] = useState<PromotionalPopup[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState<'banner' | 'logo' | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<EditorSubTab>('content');
  const [formState, setFormState] = useState<Partial<PromotionalPopup>>(createEmptyPopupDraft);

  const [previewPopup, setPreviewPopup] = useState<PromotionalPopup | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [deleteTarget, setDeleteTarget] = useState<PromotionalPopup | null>(null);
  const [deleting, setDeleting] = useState(false);

  const showNotice = useCallback((type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
  }, []);

  const fetchPopups = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/popups', { headers, cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Unable to load popups (HTTP ${res.status})`);
      }
      setPopups(Array.isArray(data.popups) ? data.popups : []);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to load popups from database.');
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    fetchPopups();
  }, [fetchPopups]);

  const handleOpenCreate = () => {
    setEditingId(null);
    setFormState(createEmptyPopupDraft());
    setEditorTab('content');
    setEditorOpen(true);
  };

  const handleOpenEdit = (popup: PromotionalPopup) => {
    setEditingId(popup.id);
    setFormState({ ...popup });
    setEditorTab('content');
    setEditorOpen(true);
  };

  const handleApplyTemplate = (draft: Partial<PromotionalPopup>) => {
    setFormState((prev) => ({
      ...prev,
      ...draft,
    }));
    showNotice('success', 'Preset template applied. Customize any field or click Save & Publish.');
  };

  const handleImageUpload = async (file: File | undefined, field: 'bannerImage' | 'logo') => {
    if (!file) return;
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      showNotice('error', 'Please upload a PNG, JPG, WebP, or GIF image file.');
      return;
    }

    setUploadingTarget(field === 'bannerImage' ? 'banner' : 'logo');
    try {
      const compressedDataUrl = await compressAndFormatImage(file, {
        maxWidth: field === 'logo' ? 320 : 1280,
        maxHeight: field === 'logo' ? 320 : 800,
        quality: 0.85,
      });

      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/popups/upload-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileName: file.name || `${field}.jpg`,
          fileData: compressedDataUrl,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.url) {
        throw new Error(data?.error || 'Image upload validation failed.');
      }

      setFormState((prev) => ({ ...prev, [field]: data.url }));
      showNotice(
        'success',
        field === 'bannerImage'
          ? 'Banner image uploaded and attached.'
          : 'Business logo uploaded and attached.'
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to upload image.');
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSavePopup = async (targetMode: 'draft' | 'publish' | 'keep') => {
    setSaving(true);
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const statusOverride =
        targetMode === 'publish'
          ? { popupStatus: 'published' as PopupStatus, isEnabled: true }
          : targetMode === 'draft'
            ? { popupStatus: 'draft' as PopupStatus }
            : {};

      const payload: Partial<PromotionalPopup> = {
        ...formState,
        ...statusOverride,
      };

      const url = editingId ? `/api/popups/${encodeURIComponent(editingId)}` : '/api/popups';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.popup) {
        throw new Error(data?.error || `Save failed (HTTP ${res.status})`);
      }

      setEditorOpen(false);
      setEditingId(null);
      await fetchPopups();
      notifyPublicPopupTabs();
      showNotice(
        'success',
        targetMode === 'publish'
          ? 'Popup saved and published live to the public website.'
          : 'Popup changes saved to the database.'
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not save promotional popup.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (
    popup: PromotionalPopup,
    nextStatus: PopupStatus,
    nextEnabled: boolean
  ) => {
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/popups/${encodeURIComponent(popup.id)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ popupStatus: nextStatus, isEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not update popup status.');
      }
      await fetchPopups();
      notifyPublicPopupTabs();
      showNotice(
        'success',
        nextEnabled && nextStatus === 'published'
          ? `"${popup.title}" is now live on the public website.`
          : `"${popup.title}" has been disabled and removed from public view.`
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Status update failed.');
    }
  };

  const confirmDeletePopup = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/popups/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Delete failed.');
      }
      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      await fetchPopups();
      notifyPublicPopupTabs();
      showNotice('success', `"${deletedTitle}" was permanently deleted and removed from the public site.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not delete popup.');
    } finally {
      setDeleting(false);
    }
  };

  const normalizedPopups = useMemo(() => {
    return popups.map((p) => ({
      ...p,
      popupStatus: resolveEffectivePopupStatus(p),
    }));
  }, [popups]);

  const filteredPopups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedPopups.filter((p) => {
      if (statusFilter !== 'all' && p.popupStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.headline.toLowerCase().includes(q) ||
        p.businessName.toLowerCase().includes(q) ||
        p.buttonDestination.toLowerCase().includes(q)
      );
    });
  }, [normalizedPopups, searchQuery, statusFilter]);

  const counts = useMemo(() => {
    const c = { all: normalizedPopups.length, published: 0, draft: 0, disabled: 0, expired: 0 };
    for (const p of normalizedPopups) {
      if (p.popupStatus in c) {
        c[p.popupStatus as keyof typeof c] += 1;
      }
    }
    return c;
  }, [normalizedPopups]);

  const draftPreviewModel: PromotionalPopup = {
    id: editingId || 'preview_draft',
    title: formState.title || 'Popup Preview',
    businessName: formState.businessName || 'Your Business',
    headline: formState.headline || 'Your Promotional Headline Appears Here',
    description:
      formState.description ||
      'Supporting promotional text describing your offer or announcement.',
    bannerImage: formState.bannerImage || '',
    logo: formState.logo || '',
    buttonText: formState.buttonText || 'Claim Offer',
    buttonActionType: formState.buttonActionType || 'WEBSITE',
    buttonDestination: formState.buttonDestination || 'https://example.com',
    popupStatus: formState.popupStatus || 'draft',
    isEnabled: formState.isEnabled !== false,
    displayDelay: Number(formState.displayDelay || 0),
    displayFrequency: formState.displayFrequency || 'once_per_session',
    startDate: formState.startDate || '',
    endDate: formState.endDate || '',
    backgroundColor: formState.backgroundColor || '#FFFFFF',
    buttonColor: formState.buttonColor || '#DC2626',
    buttonTextColor: formState.buttonTextColor || '#FFFFFF',
    textColor: formState.textColor || '#0F172A',
    fontFamily: formState.fontFamily || 'Plus Jakarta Sans',
    maxWidth: Number(formState.maxWidth || 560),
    minHeight: Number(formState.minHeight || 0),
    borderRadius: Number(formState.borderRadius ?? 18),
    openInNewTab: formState.openInNewTab !== false,
    priority: Number(formState.priority || 0),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  return (
    <div className="space-y-6 font-sans text-slate-900">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 m-0">
            Popup Management
          </h2>
          <p className="text-sm text-slate-600 mt-1 m-0">
            Create, customize, schedule, and synchronize promotional popups directly to the public website in real time.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-2 tabular-nums">
            <span>Total: {counts.all}</span>
            <span aria-hidden="true">·</span>
            <span>Published: {counts.published}</span>
            <span aria-hidden="true">·</span>
            <span>Draft: {counts.draft}</span>
            <span aria-hidden="true">·</span>
            <span>Disabled: {counts.disabled}</span>
            <span aria-hidden="true">·</span>
            <span>Signed in as {adminUser.email}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={fetchPopups}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Popup</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search & Status Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by popup name, headline, brand, or URL..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'published', label: `Published (${counts.published})` },
              { id: 'draft', label: `Draft (${counts.draft})` },
              { id: 'disabled', label: `Disabled (${counts.disabled})` },
              { id: 'expired', label: `Expired (${counts.expired})` },
            ] as Array<{ id: StatusFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Popup Listing Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-slate-700" />
            <span className="text-sm font-medium">Loading promotional popups...</span>
          </div>
        ) : filteredPopups.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Megaphone className="w-9 h-9 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900 m-0">
              {popups.length === 0 ? 'No promotional popups created yet' : 'No popups match your filter'}
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto m-0">
              Create your first promotional popup to showcase seasonal offers, urgent announcements, or direct contact prompts on the public website.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={handleOpenCreate}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Popup</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Thumbnail &amp; Name</th>
                  <th className="py-3 px-4">Promotional Headline</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Start Date</th>
                  <th className="py-3 px-4">Expiration Date</th>
                  <th className="py-3 px-4">Last Updated</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredPopups.map((popup) => {
                  const status = popup.popupStatus;
                  const isLive = status === 'published' && popup.isEnabled;
                  return (
                    <tr key={popup.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-16 h-11 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0">
                            {popup.bannerImage ? (
                              <img
                                src={popup.bannerImage}
                                alt={popup.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-400">
                                <ImageIcon className="w-4 h-4" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate max-w-[180px]">
                              {popup.title}
                            </div>
                            <div className="text-xs text-slate-500 truncate max-w-[180px]">
                              {popup.businessName || 'No business name'} · Priority {popup.priority}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 align-middle">
                        <div className="max-w-[260px]">
                          <div className="font-semibold text-slate-800 truncate">
                            {popup.headline}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {popup.buttonActionType} · {popup.buttonText} ({popup.displayDelay}ms)
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        {status === 'published' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Published</span>
                          </span>
                        )}
                        {status === 'draft' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Draft</span>
                          </span>
                        )}
                        {status === 'disabled' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
                            <PauseCircle className="w-3.5 h-3.5" />
                            <span>Disabled</span>
                          </span>
                        )}
                        {status === 'expired' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Expired</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 align-middle text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {popup.startDate ? formatReadableDate(popup.startDate) : 'Immediate'}
                      </td>

                      <td className="py-3 px-4 align-middle text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {popup.endDate ? formatReadableDate(popup.endDate) : 'No expiration'}
                      </td>

                      <td className="py-3 px-4 align-middle text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatReadableDate(popup.updatedAt)}
                      </td>

                      <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(popup)}
                            title="Edit popup"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewPopup(popup)}
                            title="Preview popup"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                          {isLive ? (
                            <button
                              type="button"
                              onClick={() => handleQuickStatusChange(popup, 'disabled', false)}
                              title="Disable popup"
                              className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>Disable</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleQuickStatusChange(popup, 'published', true)}
                              title="Publish popup live"
                              className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Publish</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(popup)}
                            title="Delete popup"
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal with Live Desktop & Mobile Preview */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs p-3 sm:p-6 flex items-center justify-center overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
            {/* Editor Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 m-0">
                  {editingId ? 'Edit Promotional Popup' : 'Create Promotional Popup'}
                </h3>
                <p className="text-xs text-slate-500 m-0">
                  Changes sync automatically to the live public website upon saving and publishing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!editingId &&
                  PRESET_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => handleApplyTemplate(tpl.draft)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Preset: {tpl.label}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  aria-label="Close editor"
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Editor Body: Form Left + Live Preview Right */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
                <div className="px-5 pt-3 border-b border-slate-200 flex gap-2 overflow-x-auto">
                  {[
                    { id: 'content' as EditorSubTab, label: 'Content & Media' },
                    { id: 'design' as EditorSubTab, label: 'Colors, Fonts & Size' },
                    { id: 'behavior' as EditorSubTab, label: 'CTA, Schedule & Sync' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEditorTab(tab.id)}
                      className={`py-2.5 px-3 text-xs font-bold border-b-2 whitespace-nowrap cursor-pointer ${
                        editorTab === tab.id
                          ? 'border-slate-900 text-slate-900'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="p-5 space-y-4 overflow-y-auto">
                  {editorTab === 'content' && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Popup Name / Internal Title *
                          </label>
                          <input
                            type="text"
                            value={formState.title || ''}
                            onChange={(e) => setFormState((p) => ({ ...p, title: e.target.value }))}
                            placeholder="e.g. Christmas Festive Offer"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Business / Brand Name
                          </label>
                          <input
                            type="text"
                            value={formState.businessName || ''}
                            onChange={(e) => setFormState((p) => ({ ...p, businessName: e.target.value }))}
                            placeholder="e.g. Azure Crest Hospitality"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Promotional Headline *
                        </label>
                        <input
                          type="text"
                          value={formState.headline || ''}
                          onChange={(e) => setFormState((p) => ({ ...p, headline: e.target.value }))}
                          placeholder="e.g. Unlock 30% Off All Direct Holiday Bookings"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Promotional Description
                        </label>
                        <textarea
                          rows={3}
                          value={formState.description || ''}
                          onChange={(e) => setFormState((p) => ({ ...p, description: e.target.value }))}
                          placeholder="Describe your limited-time campaign or announcement..."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block text-xs font-bold text-slate-700">
                            Promotional Banner Image
                          </label>
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setFormState((p) => ({
                                  ...p,
                                  bannerImage: '/assets/promo-christmas-banner.jpg',
                                }))
                              }
                              className="font-semibold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                            >
                              Holiday Photo
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormState((p) => ({
                                  ...p,
                                  bannerImage: '/assets/promo-hospitality-banner.jpg',
                                }))
                              }
                              className="font-semibold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                            >
                              Suite Photo
                            </button>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={formState.bannerImage || ''}
                            onChange={(e) => setFormState((p) => ({ ...p, bannerImage: e.target.value }))}
                            placeholder="https://... or upload an image file"
                            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                          />
                          <label className="px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                            {uploadingTarget === 'banner' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Upload className="w-4 h-4" />
                            )}
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              onChange={(e) => handleImageUpload(e.target.files?.[0], 'bannerImage')}
                              className="sr-only"
                            />
                          </label>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Business Logo (Optional URL or Upload)
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={formState.logo || ''}
                            onChange={(e) => setFormState((p) => ({ ...p, logo: e.target.value }))}
                            placeholder="Leave blank for automatic brand monogram"
                            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/20"
                          />
                          <label className="px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                            {uploadingTarget === 'logo' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Upload className="w-4 h-4" />
                            )}
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              onChange={(e) => handleImageUpload(e.target.files?.[0], 'logo')}
                              className="sr-only"
                            />
                          </label>
                        </div>
                      </div>
                    </>
                  )}

                  {editorTab === 'design' && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Popup Background
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={formState.backgroundColor || '#FFFFFF'}
                              onChange={(e) => setFormState((p) => ({ ...p, backgroundColor: e.target.value }))}
                              className="w-10 h-9 rounded border border-slate-300 p-0.5 cursor-pointer"
                            />
                            <input
                              type="text"
                              value={formState.backgroundColor || '#FFFFFF'}
                              onChange={(e) => setFormState((p) => ({ ...p, backgroundColor: e.target.value }))}
                              className="flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Popup Text Colour
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={formState.textColor || '#0F172A'}
                              onChange={(e) => setFormState((p) => ({ ...p, textColor: e.target.value }))}
                              className="w-10 h-9 rounded border border-slate-300 p-0.5 cursor-pointer"
                            />
                            <input
                              type="text"
                              value={formState.textColor || '#0F172A'}
                              onChange={(e) => setFormState((p) => ({ ...p, textColor: e.target.value }))}
                              className="flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            CTA Button Colour
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={formState.buttonColor || '#DC2626'}
                              onChange={(e) => setFormState((p) => ({ ...p, buttonColor: e.target.value }))}
                              className="w-10 h-9 rounded border border-slate-300 p-0.5 cursor-pointer"
                            />
                            <input
                              type="text"
                              value={formState.buttonColor || '#DC2626'}
                              onChange={(e) => setFormState((p) => ({ ...p, buttonColor: e.target.value }))}
                              className="flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            CTA Button Text Colour
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={formState.buttonTextColor || '#FFFFFF'}
                              onChange={(e) => setFormState((p) => ({ ...p, buttonTextColor: e.target.value }))}
                              className="w-10 h-9 rounded border border-slate-300 p-0.5 cursor-pointer"
                            />
                            <input
                              type="text"
                              value={formState.buttonTextColor || '#FFFFFF'}
                              onChange={(e) => setFormState((p) => ({ ...p, buttonTextColor: e.target.value }))}
                              className="flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Font Family
                        </label>
                        <select
                          value={formState.fontFamily || 'Plus Jakarta Sans'}
                          onChange={(e) =>
                            setFormState((p) => ({ ...p, fontFamily: e.target.value as PopupFontFamily }))
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Plus Jakarta Sans">Plus Jakarta Sans (Modern Geometric)</option>
                          <option value="DM Sans">DM Sans (Clean Editorial)</option>
                          <option value="Playfair Display">Playfair Display (Luxury Serif)</option>
                          <option value="System Sans">System Native Sans</option>
                        </select>
                      </div>

                      <div className="space-y-3 pt-1">
                        <div>
                          <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                            <span>Max Width</span>
                            <span className="font-mono">{formState.maxWidth || 560}px</span>
                          </div>
                          <input
                            type="range"
                            min={340}
                            max={860}
                            step={10}
                            value={formState.maxWidth || 560}
                            onChange={(e) => setFormState((p) => ({ ...p, maxWidth: Number(e.target.value) }))}
                            className="w-full accent-slate-900"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                            <span>Minimum Height</span>
                            <span className="font-mono">
                              {Number(formState.minHeight) > 0 ? `${formState.minHeight}px` : 'Auto'}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={680}
                            step={20}
                            value={formState.minHeight || 0}
                            onChange={(e) => setFormState((p) => ({ ...p, minHeight: Number(e.target.value) }))}
                            className="w-full accent-slate-900"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                            <span>Corner Border Radius</span>
                            <span className="font-mono">{formState.borderRadius ?? 18}px</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={36}
                            value={formState.borderRadius ?? 18}
                            onChange={(e) => setFormState((p) => ({ ...p, borderRadius: Number(e.target.value) }))}
                            className="w-full accent-slate-900"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {editorTab === 'behavior' && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          CTA Button Text *
                        </label>
                        <input
                          type="text"
                          value={formState.buttonText || ''}
                          onChange={(e) => setFormState((p) => ({ ...p, buttonText: e.target.value }))}
                          placeholder="e.g. Claim Offer Now"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          CTA Action Type *
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              { id: 'WEBSITE', label: 'Website URL', icon: Globe },
                              { id: 'EMAIL', label: 'Email (mailto:)', icon: Mail },
                              { id: 'PHONE', label: 'Phone (tel:)', icon: Phone },
                            ] as Array<{ id: PopupActionType; label: string; icon: any }>
                          ).map((item) => {
                            const Icon = item.icon;
                            const active = (formState.buttonActionType || 'WEBSITE') === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  setFormState((p) => ({
                                    ...p,
                                    buttonActionType: item.id,
                                  }))
                                }
                                className={`py-2 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Destination *
                        </label>
                        <input
                          type="text"
                          value={formState.buttonDestination || ''}
                          onChange={(e) => setFormState((p) => ({ ...p, buttonDestination: e.target.value }))}
                          placeholder={
                            formState.buttonActionType === 'EMAIL'
                              ? 'offers@yourbusiness.com'
                              : formState.buttonActionType === 'PHONE'
                                ? '+234 800 000 0000'
                                : 'https://yourwebsite.com/offer'
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>

                      {(formState.buttonActionType || 'WEBSITE') === 'WEBSITE' && (
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formState.openInNewTab !== false}
                            onChange={(e) => setFormState((p) => ({ ...p, openInNewTab: e.target.checked }))}
                            className="w-4 h-4 accent-slate-900"
                          />
                          <span>Open website destination in new browser tab</span>
                        </label>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Display Delay (ms)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={60000}
                            step={250}
                            value={formState.displayDelay ?? 1500}
                            onChange={(e) =>
                              setFormState((p) => ({ ...p, displayDelay: Math.max(0, Number(e.target.value) || 0) }))
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Display Frequency
                          </label>
                          <select
                            value={formState.displayFrequency || 'once_per_session'}
                            onChange={(e) =>
                              setFormState((p) => ({
                                ...p,
                                displayFrequency: e.target.value as PopupDisplayFrequency,
                              }))
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="once_per_session">Once per session</option>
                            <option value="once_per_visitor">Once per visitor</option>
                            <option value="every_visit">On every page visit</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="flex items-center gap-1 text-xs font-bold text-slate-700 mb-1">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>Start Date (Optional)</span>
                          </label>
                          <input
                            type="datetime-local"
                            value={toDateTimeLocal(formState.startDate)}
                            onChange={(e) =>
                              setFormState((p) => ({ ...p, startDate: fromDateTimeLocal(e.target.value) }))
                            }
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                          />
                        </div>

                        <div>
                          <label className="flex items-center gap-1 text-xs font-bold text-slate-700 mb-1">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>Expiration Date (Optional)</span>
                          </label>
                          <input
                            type="datetime-local"
                            value={toDateTimeLocal(formState.endDate)}
                            onChange={(e) =>
                              setFormState((p) => ({ ...p, endDate: fromDateTimeLocal(e.target.value) }))
                            }
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-2 border-t border-slate-200">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Priority Order (Higher shows first)
                          </label>
                          <input
                            type="number"
                            min={-100}
                            max={1000}
                            value={formState.priority ?? 10}
                            onChange={(e) =>
                              setFormState((p) => ({ ...p, priority: Number(e.target.value) || 0 }))
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                          />
                        </div>

                        <label className="flex items-center gap-2.5 text-xs font-bold text-slate-800 pt-4 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formState.isEnabled !== false}
                            onChange={(e) => setFormState((p) => ({ ...p, isEnabled: e.target.checked }))}
                            className="w-4 h-4 accent-slate-900"
                          />
                          <span>Popup Enabled (Show when published &amp; within schedule)</span>
                        </label>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Right Column: Real-Time Responsive Preview */}
              <div className="lg:col-span-6 bg-slate-100 p-4 sm:p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Live Responsive Preview
                  </span>
                  <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('desktop')}
                      className={`px-2.5 py-1 rounded text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                        previewViewport === 'desktop'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('mobile')}
                      className={`px-2.5 py-1 rounded text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                        previewViewport === 'mobile'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Mobile</span>
                    </button>
                  </div>
                </div>

                <div className="flex-1 flex items-center justify-center">
                  <div
                    className={`rounded-xl overflow-hidden border border-slate-300 shadow-sm transition-all duration-200 ${
                      previewViewport === 'mobile' ? 'w-[375px] max-w-full min-h-[540px]' : 'w-full min-h-[460px]'
                    }`}
                  >
                    <PromotionalPopupModal
                      popup={draftPreviewModel}
                      isOpen={true}
                      onClose={() => {}}
                      mode="embedded"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Editor Footer Actions */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSavePopup('draft')}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Save as Draft
                </button>
                {editingId && formState.popupStatus === 'published' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSavePopup('keep')}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save Changes Live'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSavePopup('publish')}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Save &amp; Publish Live</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Table Preview Modal */}
      {previewPopup && (
        <div
          onClick={() => setPreviewPopup(null)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs p-3 sm:p-6 flex flex-col items-center justify-center gap-3 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl px-4 py-2 flex items-center gap-3 shadow-lg"
          >
            <span className="text-xs font-bold text-slate-700">Preview Mode:</span>
            <button
              type="button"
              onClick={() => setPreviewViewport('desktop')}
              className={`px-2.5 py-1 rounded text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                previewViewport === 'desktop' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewViewport('mobile')}
              className={`px-2.5 py-1 rounded text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                previewViewport === 'mobile' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile</span>
            </button>
            <button
              type="button"
              onClick={() => setPreviewPopup(null)}
              className="px-2.5 py-1 rounded border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Close Preview
            </button>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className={`rounded-2xl overflow-hidden shadow-2xl border border-white/20 transition-all ${
              previewViewport === 'mobile' ? 'w-[375px] max-w-full' : 'w-full max-w-3xl'
            }`}
          >
            <PromotionalPopupModal
              popup={previewPopup}
              isOpen={true}
              onClose={() => setPreviewPopup(null)}
              mode="embedded"
            />
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs p-4 flex items-center justify-center">
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 m-0">Delete Promotional Popup?</h3>
            <p className="text-sm text-slate-600 m-0">
              Are you sure you want to permanently delete <strong>{deleteTarget.title}</strong>? If currently published, it will immediately disappear from the public website.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDeletePopup}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PopupManager;
