import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Plus,
  Copy,
  Edit3,
  Trash2,
  Eye,
  Code2,
  ShieldCheck,
  Search,
  Check,
  Upload,
  Globe,
  Power,
  Star,
  Calendar,
  ArrowLeft,
  Loader2,
  ExternalLink,
  X,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import {
  CountdownCategory,
  CountdownColorPreset,
  CountdownEvent,
  CountdownLayoutStyle,
  CountdownPermission,
  CountdownStatus,
  CountdownThemeMode,
  CBTUser
} from '../../types';
import {
  COUNTDOWN_CATEGORIES,
  COUNTDOWN_CATEGORY_LABELS,
  COUNTDOWN_COLOR_PRESETS,
  COUNTDOWN_PERMISSIONS_LIST
} from '../../utils/countdownPresets';
import { getCurrentUserToken, uploadToR2 } from '../../services/r2-client';
import { compressAndFormatImage } from '../../utils/imageCompressor';
import { CountdownPreviewCard } from './CountdownPreviewCard';

interface CountdownManagerProps {
  adminUser: CBTUser;
}

interface AdminDirectoryEntry {
  id: string;
  email: string;
  name: string;
  role: string;
}

const COMMON_TIMEZONES = [
  'UTC',
  'Africa/Lagos',
  'Europe/London',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'local'
];

function toDateTimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocalValue(val: string): string {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString();
}

function createDraftFromCategory(categoryId: CountdownCategory = 'custom'): Partial<CountdownEvent> {
  const cat = COUNTDOWN_CATEGORIES.find((c) => c.id === categoryId) || COUNTDOWN_CATEGORIES[COUNTDOWN_CATEGORIES.length - 1];
  return {
    title: cat.defaultTitle,
    description: cat.defaultDescription,
    category: cat.id,
    targetDate: cat.computeDefaultTargetDate(),
    timezone: 'Africa/Lagos',
    completionMessage: cat.defaultCompletionMessage,
    backgroundImageUrl: '',
    theme: 'dark',
    colorPreset: cat.suggestedPreset,
    customColors: {},
    showBranding: true,
    brandingText: 'Powered by Tonygists',
    brandingUrl: 'https://sth.tonygists.name.ng',
    status: 'draft',
    isActive: false,
    isDefault: false,
    publishAt: '',
    targetDomains: ['*'],
    layoutStyle: 'hero_banner'
  };
}

export const CountdownManager: React.FC<CountdownManagerProps> = ({ adminUser }) => {
  const [events, setEvents] = useState<CountdownEvent[]>([]);
  const [permissionsMap, setPermissionsMap] = useState<Record<string, CountdownPermission[]>>({});
  const [currentPermissions, setCurrentPermissions] = useState<CountdownPermission[]>([
    'view',
    'create',
    'edit',
    'delete',
    'publish',
    'configure'
  ]);
  const [admins, setAdmins] = useState<AdminDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Editor state
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [formState, setFormState] = useState<Partial<CountdownEvent>>(() => createDraftFromCategory('christmas'));
  const [domainsText, setDomainsText] = useState('*');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Modals
  const [embedTargetEvent, setEmbedTargetEvent] = useState<CountdownEvent | 'default' | null>(null);
  const [embedBaseUrl, setEmbedBaseUrl] = useState<string>(() => {
    if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
      return window.location.origin;
    }
    return 'https://sth.tonygists.name.ng';
  });
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);

  const [previewModalEvent, setPreviewModalEvent] = useState<CountdownEvent | null>(null);
  const [previewMode, setPreviewMode] = useState<'instant' | 'live_widget'>('instant');

  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [draftPermsMap, setDraftPermsMap] = useState<Record<string, CountdownPermission[]>>({});
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [savingPerms, setSavingPerms] = useState(false);

  const hasPerm = useCallback(
    (perm: CountdownPermission) => currentPermissions.includes(perm),
    [currentPermissions]
  );

  const fetchCountdowns = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/countdowns', { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Unable to load countdowns (HTTP ${res.status})`);
      }

      setEvents(Array.isArray(data.events) ? data.events : []);
      setPermissionsMap(data.permissions && typeof data.permissions === 'object' ? data.permissions : {});
      if (Array.isArray(data.currentPermissions)) {
        setCurrentPermissions(data.currentPermissions);
      }
      setAdmins(Array.isArray(data.admins) ? data.admins : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load countdowns.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCountdowns();
  }, [fetchCountdowns]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedbackBanner({ type, text });
    window.setTimeout(() => {
      setFeedbackBanner((cur) => (cur?.text === text ? null : cur));
    }, 4500);
  };

  const openCreateEditor = (categoryId: CountdownCategory = 'custom') => {
    if (!hasPerm('create')) return;
    const draft = createDraftFromCategory(categoryId);
    setEditingEventId(null);
    setFormState(draft);
    setDomainsText('*');
    setIsEditorOpen(true);
  };

  const openEditEditor = (ev: CountdownEvent) => {
    if (!hasPerm('edit') && !hasPerm('view')) return;
    setEditingEventId(ev.id);
    setFormState({
      ...ev,
      customColors: ev.customColors ? { ...ev.customColors } : {}
    });
    setDomainsText((ev.targetDomains && ev.targetDomains.length > 0 ? ev.targetDomains : ['*']).join('\n'));
    setIsEditorOpen(true);
  };

  const handleApplyCategoryPreset = (catId: CountdownCategory) => {
    const cat = COUNTDOWN_CATEGORIES.find((c) => c.id === catId);
    if (!cat) return;
    setFormState((prev) => ({
      ...prev,
      category: cat.id,
      title: prev.id ? prev.title : cat.defaultTitle,
      description: prev.id ? prev.description : cat.defaultDescription,
      completionMessage: prev.id ? prev.completionMessage : cat.defaultCompletionMessage,
      colorPreset: cat.suggestedPreset,
      targetDate: prev.id ? prev.targetDate : cat.computeDefaultTargetDate()
    }));
  };

  const handleBackgroundImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const compressedDataUrl = await compressAndFormatImage(file, {
        maxWidth: 1440,
        maxHeight: 900,
        quality: 0.82
      });
      try {
        const uploaded = await uploadToR2({
          base64Data: compressedDataUrl,
          fileName: file.name || 'countdown-bg.jpg',
          category: 'countdowns',
          entityId: editingEventId || 'draft'
        });
        setFormState((prev) => ({ ...prev, backgroundImageUrl: uploaded.downloadUrl }));
        showNotice('success', 'Background image uploaded to Cloudflare R2.');
      } catch {
        setFormState((prev) => ({ ...prev, backgroundImageUrl: compressedDataUrl }));
        showNotice('success', 'Background image optimized and attached.');
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not process selected image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const saveEventPayload = async (overridePublish?: boolean) => {
    if (editingEventId && !hasPerm('edit')) {
      showNotice('error', 'You do not have Edit permission.');
      return;
    }
    if (!editingEventId && !hasPerm('create')) {
      showNotice('error', 'You do not have Create permission.');
      return;
    }

    setSaving(true);
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const parsedDomains = domainsText
        .split(/[\n,;]+/)
        .map((d) => d.trim())
        .filter(Boolean);

      const payload: Partial<CountdownEvent> = {
        ...formState,
        targetDomains: parsedDomains.length > 0 ? parsedDomains : ['*'],
        ...(overridePublish
          ? {
              status: 'published',
              isActive: true
            }
          : {})
      };

      const url = editingEventId ? `/api/countdowns/${encodeURIComponent(editingEventId)}` : '/api/countdowns';
      const method = editingEventId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save countdown event.');
      }

      await fetchCountdowns();
      setIsEditorOpen(false);
      setEditingEventId(null);
      showNotice(
        'success',
        overridePublish
          ? 'Countdown saved and published live!'
          : editingEventId
          ? 'Countdown updated.'
          : 'Countdown created.'
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to save countdown.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveEventPayload(false);
  };

  const handleDuplicate = async (ev: CountdownEvent) => {
    if (!hasPerm('create')) return;
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/countdowns', {
        method: 'POST',
        headers,
        body: JSON.stringify({ duplicateFromId: ev.id, title: `${ev.title} (Copy)` })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Duplicate failed.');
      await fetchCountdowns();
      showNotice('success', `Duplicated "${ev.title}" as a draft.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to duplicate countdown.');
    }
  };

  const handleStatusPatch = async (
    ev: CountdownEvent,
    patch: Partial<{ status: CountdownStatus; isActive: boolean; isDefault: boolean }>
  ) => {
    if (!hasPerm('publish')) return;
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/countdowns/${encodeURIComponent(ev.id)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(patch)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Status update failed.');
      await fetchCountdowns();
      showNotice('success', 'Countdown status updated.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to update status.');
    }
  };

  const handleDelete = async (ev: CountdownEvent) => {
    if (!hasPerm('delete')) return;
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/countdowns/${encodeURIComponent(ev.id)}`, {
        method: 'DELETE',
        headers
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Delete failed.');
      await fetchCountdowns();
      showNotice('success', `Deleted "${ev.title}".`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to delete countdown.');
    }
  };

  const openPermissionsDrawer = () => {
    const initialMap: Record<string, CountdownPermission[]> = { ...permissionsMap };
    for (const adm of admins) {
      const key = adm.email.toLowerCase().trim();
      if (!initialMap[key]) {
        initialMap[key] =
          key === 'tonygists@gmail.com' || adm.role === 'super_admin'
            ? ['view', 'create', 'edit', 'delete', 'publish', 'configure']
            : ['view', 'create', 'edit', 'publish'];
      }
    }
    setDraftPermsMap(initialMap);
    setShowPermissionsModal(true);
  };

  const toggleAdminPermission = (emailKey: string, perm: CountdownPermission) => {
    if (emailKey === 'tonygists@gmail.com') return;
    setDraftPermsMap((prev) => {
      const cur = prev[emailKey] || [];
      const next = cur.includes(perm) ? cur.filter((p) => p !== perm) : [...cur, perm];
      return { ...prev, [emailKey]: next };
    });
  };

  const handleAddAdminToPerms = () => {
    const clean = newAdminEmail.toLowerCase().trim();
    if (!clean || !clean.includes('@')) return;
    setDraftPermsMap((prev) => ({
      ...prev,
      [clean]: prev[clean] || ['view', 'create', 'edit', 'publish']
    }));
    setNewAdminEmail('');
  };

  const handleSavePermissions = async () => {
    setSavingPerms(true);
    try {
      const token = await getCurrentUserToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/countdowns/permissions', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ permissions: draftPermsMap })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save permissions.');
      setPermissionsMap(data.permissions || draftPermsMap);
      setShowPermissionsModal(false);
      showNotice('success', 'Countdown RBAC permissions saved.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not update permissions.');
    } finally {
      setSavingPerms(false);
    }
  };

  const copySnippet = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippet(label);
      window.setTimeout(() => setCopiedSnippet(null), 2000);
    } catch {
      showNotice('error', 'Clipboard copy failed — please copy manually.');
    }
  };

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && ev.category !== categoryFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const hay = `${ev.title} ${ev.description} ${ev.id} ${(ev.targetDomains || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, statusFilter, categoryFilter, searchTerm]);

  const metrics = useMemo(() => {
    const live = events.filter((e) => e.isActive && e.status === 'published').length;
    const scheduled = events.filter((e) => e.status === 'scheduled').length;
    const def = events.find((e) => e.isDefault);
    return {
      total: events.length,
      live,
      scheduled,
      defaultTitle: def ? def.title : 'Auto-Select First Active'
    };
  }, [events]);

  const cleanEmbedBase = embedBaseUrl.replace(/\/+$/, '') || 'https://sth.tonygists.name.ng';
  const buildSpecificSnippet = (id: string) =>
    `<div id="tonygists-countdown"></div>\n<script src="${cleanEmbedBase}/countdown-widget.js" data-event-id="${id}" defer></script>`;
  const buildDefaultSnippet = () =>
    `<div id="tonygists-countdown"></div>\n<script src="${cleanEmbedBase}/countdown-widget.js" data-event-id="default" defer></script>`;

  // Live Sandbox srcdoc HTML for testing the real /countdown-widget.js inside an isolated iframe
  const sandboxHtml = useMemo(() => {
    if (!previewModalEvent) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>body { margin: 0; padding: 16px; background: #f8fafc; font-family: sans-serif; }</style>
</head>
<body>
  <div id="tonygists-countdown" data-event-id="${previewModalEvent.id.replace(/"/g, '')}"></div>
  <script src="${origin}/countdown-widget.js" data-event-id="${previewModalEvent.id.replace(/"/g, '')}" defer></script>
</body>
</html>`;
  }, [previewModalEvent]);

  if (isEditorOpen) {
    const canSave = editingEventId ? hasPerm('edit') : hasPerm('create');
    const canPublish = hasPerm('publish');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setIsEditorOpen(false);
                setEditingEventId(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Countdowns
            </button>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {editingEventId ? 'Edit Countdown Event' : 'Create Countdown Event'}
              </h2>
              <p className="text-xs text-slate-500">
                Configure date, theme colors, target domains, and preview across screen sizes before publishing.
              </p>
            </div>
          </div>
          {editingEventId && (
            <span className="font-mono text-xs text-slate-500">ID: {editingEventId}</span>
          )}
        </div>

        {feedbackBanner && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-sm font-medium ${
              feedbackBanner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedbackBanner.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Form Column */}
          <form onSubmit={handleSaveEvent} className="space-y-6 lg:col-span-7">
            {/* Section 1: Event Core */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                1. Event Details & Schedule
              </h3>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Event Category
                  </label>
                  <select
                    value={formState.category || 'custom'}
                    onChange={(e) => handleApplyCategoryPreset(e.target.value as CountdownCategory)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    {COUNTDOWN_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Display Timezone
                  </label>
                  <select
                    value={formState.timezone || 'Africa/Lagos'}
                    onChange={(e) => setFormState((prev) => ({ ...prev, timezone: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz === 'local' ? "Visitor's Local Timezone" : tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Event Title *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={formState.title || ''}
                  onChange={(e) => setFormState((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g., Christmas Celebration Countdown"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Event Description
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={formState.description || ''}
                  onChange={(e) => setFormState((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Short description shown under the event title..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Target Date & Time *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={toDateTimeLocalValue(formState.targetDate)}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        targetDate: fromDateTimeLocalValue(e.target.value)
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Custom Completion Message
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={formState.completionMessage || ''}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, completionMessage: e.target.value }))
                    }
                    placeholder="Message shown when countdown hits zero"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Appearance & Branding */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                2. Theme, Colors & Background
              </h3>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Theme Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['dark', 'light'] as CountdownThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setFormState((prev) => ({ ...prev, theme: mode }))}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                          formState.theme === mode
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {mode} Theme
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Layout Style</label>
                  <select
                    value={formState.layoutStyle || 'hero_banner'}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        layoutStyle: e.target.value as CountdownLayoutStyle
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="hero_banner">Hero Banner (Full Presence)</option>
                    <option value="compact_bar">Compact Bar (Sleek Strip)</option>
                    <option value="floating_card">Floating Card</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Gradient Color Preset (Blue · Purple · Pink · Orange · Gold)
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(Object.keys(COUNTDOWN_COLOR_PRESETS) as CountdownColorPreset[]).map((key) => {
                    const p = COUNTDOWN_COLOR_PRESETS[key];
                    const selected = (formState.colorPreset || 'royal_aurora') === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFormState((prev) => ({ ...prev, colorPreset: key }))}
                        className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                          selected
                            ? 'border-indigo-600 bg-indigo-50/70'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className="h-6 w-6 shrink-0 rounded-md border border-black/10"
                          style={{ background: `linear-gradient(135deg, ${p.gradientStops.join(', ')})` }}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold text-slate-900">
                            {p.name}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  { key: 'accentPrimary', label: 'Accent 1', fallback: '#3b82f6' },
                  { key: 'accentSecondary', label: 'Accent 2', fallback: '#f59e0b' },
                  { key: 'backgroundPrimary', label: 'Bg Start', fallback: '#0f172a' },
                  { key: 'backgroundSecondary', label: 'Bg End', fallback: '#1e1b4b' },
                  { key: 'textColor', label: 'Text Color', fallback: '#f8fafc' }
                ].map((c) => {
                  const val = (formState.customColors as any)?.[c.key] || '';
                  return (
                    <div key={c.key}>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {c.label}
                      </label>
                      <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(val) ? val : c.fallback}
                          onChange={(e) =>
                            setFormState((prev) => ({
                              ...prev,
                              customColors: { ...(prev.customColors || {}), [c.key]: e.target.value }
                            }))
                          }
                          className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <span className="truncate font-mono text-[11px] text-slate-600">
                          {val || 'Auto'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {formState.customColors && Object.values(formState.customColors).some(Boolean) && (
                <button
                  type="button"
                  onClick={() => setFormState((prev) => ({ ...prev, customColors: {} }))}
                  className="text-xs font-medium text-indigo-600 hover:underline"
                >
                  Reset custom color overrides
                </button>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Background Image (Optional)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={formState.backgroundImageUrl || ''}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, backgroundImageUrl: e.target.value }))
                    }
                    placeholder="https://... or upload an image"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                    {uploadingImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadingImage ? 'Uploading...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => handleBackgroundImageUpload(e.target.files?.[0])}
                    />
                  </label>
                  {formState.backgroundImageUrl && (
                    <button
                      type="button"
                      onClick={() => setFormState((prev) => ({ ...prev, backgroundImageUrl: '' }))}
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={formState.showBranding !== false}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, showBranding: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Show Tonygists Branding
                </label>
                <input
                  type="text"
                  disabled={formState.showBranding === false}
                  value={formState.brandingText || ''}
                  onChange={(e) => setFormState((prev) => ({ ...prev, brandingText: e.target.value }))}
                  placeholder="Powered by Tonygists"
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:opacity-50"
                />
                <input
                  type="url"
                  disabled={formState.showBranding === false}
                  value={formState.brandingUrl || ''}
                  onChange={(e) => setFormState((prev) => ({ ...prev, brandingUrl: e.target.value }))}
                  placeholder="https://sth.tonygists.name.ng"
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 disabled:opacity-50"
                />
              </div>
            </div>

            {/* Section 3: Publication & Domains */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                  3. Publication & Target Websites
                </h3>
                {!canPublish && (
                  <span className="text-xs font-medium text-amber-700">
                    Publish permission required to go live
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Publication Status
                  </label>
                  <select
                    disabled={!canPublish}
                    value={formState.status || 'draft'}
                    onChange={(e) => {
                      const nextStatus = e.target.value as CountdownStatus;
                      setFormState((prev) => ({
                        ...prev,
                        status: nextStatus,
                        isActive:
                          nextStatus === 'published' || nextStatus === 'scheduled'
                            ? true
                            : nextStatus === 'archived'
                            ? false
                            : prev.isActive
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                  >
                    <option value="draft">Draft (Hidden)</option>
                    <option value="published">Published</option>
                    <option value="scheduled">Scheduled Publication</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>

                {formState.status === 'scheduled' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Publish At (Date & Time)
                    </label>
                    <input
                      type="datetime-local"
                      disabled={!canPublish}
                      required={formState.status === 'scheduled'}
                      value={toDateTimeLocalValue(formState.publishAt)}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          publishAt: fromDateTimeLocalValue(e.target.value)
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    disabled={!canPublish}
                    checked={Boolean(formState.isActive)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormState((prev) => ({
                        ...prev,
                        isActive: checked,
                        status:
                          checked && (!prev.status || prev.status === 'draft' || prev.status === 'archived')
                            ? 'published'
                            : prev.status
                      }));
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Active on Homepage & External Embed Widgets
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    disabled={!canPublish}
                    checked={Boolean(formState.isDefault)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormState((prev) => ({
                        ...prev,
                        isDefault: checked,
                        isActive: checked ? true : prev.isActive,
                        status:
                          checked && (!prev.status || prev.status === 'draft' || prev.status === 'archived')
                            ? 'published'
                            : prev.status
                      }));
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  Set as Default Countdown (for <code className="font-mono">data-event-id="default"</code>)
                </label>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Allowed Websites & Subdomains (one per line, or <code className="font-mono">*</code> for all sites)
                </label>
                <textarea
                  rows={3}
                  value={domainsText}
                  onChange={(e) => setDomainsText(e.target.value)}
                  placeholder={'*\n*.tonygists.name.ng\nblog.tonygists.name.ng'}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Supports exact domains (e.g., <code className="font-mono">events.tonygists.name.ng</code>) or wildcards (e.g., <code className="font-mono">*.tonygists.name.ng</code>).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsEditorOpen(false);
                  setEditingEventId(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              {canSave && (
                <>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {editingEventId ? 'Save Changes' : 'Save Draft'}
                  </button>
                  {canPublish && (!formState.isActive || formState.status !== 'published') && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveEventPayload(true)}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                      Save & Publish Live
                    </button>
                  )}
                </>
              )}
            </div>
          </form>

          {/* Right Live Preview Column */}
          <div className="lg:col-span-5">
            <div className="sticky top-4 rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Live Responsive Preview</h3>
                  <p className="text-[11px] text-slate-500">
                    Matches the embeddable widget output across screen sizes
                  </p>
                </div>
              </div>
              <CountdownPreviewCard event={formState} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Tonygists Smart Countdown Manager
            </h2>
            <p className="text-xs text-slate-500">
              Create, customize, schedule, and embed live countdown widgets across Tonygists websites and external domains.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchCountdowns}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {hasPerm('configure') && (
            <button
              type="button"
              onClick={openPermissionsDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
              Permissions
            </button>
          )}

          {hasPerm('view') && (
            <button
              type="button"
              onClick={() => setEmbedTargetEvent('default')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Code2 className="h-3.5 w-3.5 text-slate-600" />
              Default Embed Code
            </button>
          )}

          {hasPerm('create') && (
            <button
              type="button"
              onClick={() => openCreateEditor('custom')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              New Countdown
            </button>
          )}
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm font-medium ${
            feedbackBanner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Countdowns</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{metrics.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Live & Active</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600">{metrics.live}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Scheduled</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-indigo-600">{metrics.scheduled}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Default Site Widget</p>
          <p className="mt-1.5 truncate text-sm font-bold text-slate-900" title={metrics.defaultTitle}>
            {metrics.defaultTitle}
          </p>
        </div>
      </div>

      {/* Quick Category Launchers */}
      {hasPerm('create') && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Quick-Create Event Templates
            </h3>
            <span className="text-[11px] text-slate-400">Pre-fills date, copy & gradient theme</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {COUNTDOWN_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => openCreateEditor(cat.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <Plus className="h-3 w-3 opacity-60" />
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search countdowns by title, ID, or domain..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="published">Published</option>
          <option value="scheduled">Scheduled</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="all">All Categories</option>
          {COUNTDOWN_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* Events List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading countdown events...
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Clock className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              {events.length === 0 ? 'No countdown events created yet' : 'No matching countdowns'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {events.length === 0
                ? 'Choose any quick-create template above or click New Countdown to launch your first widget.'
                : 'Try adjusting your search or status filter.'}
            </p>
            {events.length === 0 && hasPerm('create') && (
              <button
                type="button"
                onClick={() => openCreateEditor('christmas')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Create First Countdown
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredEvents.map((ev) => {
              const preset = COUNTDOWN_COLOR_PRESETS[ev.colorPreset] || COUNTDOWN_COLOR_PRESETS.royal_aurora;
              const isLive = ev.isActive && ev.status === 'published';
              return (
                <div
                  key={ev.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-slate-50/70 lg:flex-row lg:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className="mt-0.5 h-10 w-2.5 shrink-0 rounded-full"
                      style={{ background: `linear-gradient(180deg, ${preset.gradientStops.join(', ')})` }}
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900">{ev.title}</span>
                        {ev.isDefault && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                            <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                            Default
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">
                          {COUNTDOWN_CATEGORY_LABELS[ev.category] || 'Custom'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Calendar className="h-3 w-3" />
                          {new Date(ev.targetDate).toLocaleString()}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Globe className="h-3 w-3" />
                          {(ev.targetDomains || ['*']).includes('*')
                            ? 'All Websites'
                            : (ev.targetDomains || []).join(', ')}
                        </span>
                        <span
                          className={`font-semibold ${
                            isLive
                              ? 'text-emerald-700'
                              : ev.status === 'scheduled'
                              ? 'text-indigo-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isLive
                            ? 'Live'
                            : ev.status === 'scheduled'
                            ? `Scheduled (${ev.publishAt ? new Date(ev.publishAt).toLocaleDateString() : ''})`
                            : ev.status === 'published'
                            ? 'Paused'
                            : ev.status.charAt(0).toUpperCase() + ev.status.slice(1)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {hasPerm('view') && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewMode('instant');
                            setPreviewModalEvent(ev);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title="Preview Countdown"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmbedTargetEvent(ev)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          title="Get Embed Code"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          Embed
                        </button>
                      </>
                    )}

                    {hasPerm('edit') && (
                      <button
                        type="button"
                        onClick={() => openEditEditor(ev)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        title="Edit Countdown"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                    )}

                    {hasPerm('create') && (
                      <button
                        type="button"
                        onClick={() => handleDuplicate(ev)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        title="Duplicate Countdown"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {hasPerm('publish') && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleStatusPatch(ev, {
                              status: 'published',
                              isActive: !ev.isActive
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            ev.isActive && ev.status === 'published'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                          title={ev.isActive ? 'Deactivate' : 'Publish & Activate'}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {ev.isActive && ev.status === 'published' ? 'Active' : 'Activate'}
                        </button>

                        {!ev.isDefault && (
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusPatch(ev, {
                                status: ev.status === 'draft' ? 'published' : ev.status,
                                isActive: true,
                                isDefault: true
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-amber-50 hover:text-amber-700"
                            title="Set as Default Widget"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}

                    {hasPerm('delete') && (
                      <button
                        type="button"
                        onClick={() => handleDelete(ev)}
                        className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                        title="Delete Countdown"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewModalEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">{previewModalEvent.title}</h3>
                <p className="text-xs text-slate-500">Event ID: {previewModalEvent.id}</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('instant')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      previewMode === 'instant' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Interactive Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('live_widget')}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      previewMode === 'live_widget' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Live Embed Script
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewModalEvent(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="p-5">
              {previewMode === 'instant' ? (
                <CountdownPreviewCard event={previewModalEvent} />
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    Rendering the real standalone <code className="font-mono">/countdown-widget.js</code> Shadow DOM embed inside an isolated iframe (requires event to be Published & Active).
                  </p>
                  <iframe
                    title="Live Countdown Embed Sandbox"
                    srcDoc={sandboxHtml}
                    className="h-[360px] w-full rounded-xl border border-slate-200 bg-slate-50"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Embed Code Modal */}
      {embedTargetEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Embed Countdown Widget
                </h3>
                <p className="text-xs text-slate-500">
                  Paste this snippet into WordPress Custom HTML, landing pages, subdomains, or any website.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmbedTargetEvent(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Hosted Widget Domain URL
                </label>
                <input
                  type="url"
                  value={embedBaseUrl}
                  onChange={(e) => setEmbedBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {embedTargetEvent !== 'default' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Specific Event Snippet ({embedTargetEvent.title})
                    </span>
                    <button
                      type="button"
                      onClick={() => copySnippet('specific', buildSpecificSnippet(embedTargetEvent.id))}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copiedSnippet === 'specific' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy HTML
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs text-slate-100">
                    {buildSpecificSnippet(embedTargetEvent.id)}
                  </pre>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Dynamic Default Snippet (Auto-switches without editing site HTML)
                  </span>
                  <button
                    type="button"
                    onClick={() => copySnippet('default', buildDefaultSnippet())}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {copiedSnippet === 'default' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy HTML
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs text-slate-100">
                  {buildDefaultSnippet()}
                </pre>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                <span>Public JSON Endpoint:</span>
                <a
                  href={`${cleanEmbedBase}/api/public/countdown?id=${
                    embedTargetEvent === 'default' ? 'default' : encodeURIComponent(embedTargetEvent.id)
                  }`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-600 hover:underline"
                >
                  /api/public/countdown
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RBAC Permissions Modal */}
      {showPermissionsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Countdown Manager Role Permissions
                </h3>
                <p className="text-xs text-slate-500">
                  Control which administrators can View, Create, Edit, Delete, Publish, or Configure countdowns.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPermissionsModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex gap-2">
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Add admin email (e.g., co-admin@tonygists.name.ng)"
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddAdminToPerms}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Add Admin
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Administrator</th>
                      {COUNTDOWN_PERMISSIONS_LIST.map((p) => (
                        <th key={p.key} className="px-2.5 py-2.5 text-center font-semibold" title={p.description}>
                          {p.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {Object.keys(draftPermsMap)
                      .sort()
                      .map((emailKey) => {
                        const isRoot = emailKey === 'tonygists@gmail.com';
                        const perms = draftPermsMap[emailKey] || [];
                        const adminInfo = admins.find((a) => a.email === emailKey);
                        return (
                          <tr key={emailKey} className="hover:bg-slate-50/60">
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-slate-900">
                                {adminInfo?.name || emailKey}
                              </div>
                              <div className="text-[11px] text-slate-500">{emailKey}</div>
                            </td>
                            {COUNTDOWN_PERMISSIONS_LIST.map((p) => (
                              <td key={p.key} className="px-2.5 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  disabled={isRoot}
                                  checked={isRoot || perms.includes(p.key)}
                                  onChange={() => toggleAdminPermission(emailKey, p.key)}
                                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 disabled:opacity-60"
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-[11px] text-slate-500">
                  Signed in as {adminUser.email}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPermissionsModal(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingPerms}
                    onClick={handleSavePermissions}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {savingPerms && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save Permissions
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
