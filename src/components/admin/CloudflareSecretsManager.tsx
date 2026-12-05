import React, { useState, useEffect } from 'react';
import {
  Key,
  ShieldCheck,
  Save,
  CheckCircle,
  AlertTriangle,
  RotateCw,
  Eye,
  EyeOff,
  Database,
  Cloud,
  Mail,
  Globe,
  Sparkles,
  Check
} from 'lucide-react';

import { auth } from '../../firebase';

async function getAdminAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        return headers;
      }
    }
    if (typeof window !== 'undefined') {
      const pinToken = localStorage.getItem('cbt_pin_session_token');
      if (pinToken) headers['Authorization'] = `Bearer ${pinToken}`;
    }
  } catch {
    // Best-effort auth header
  }
  return headers;
}

async function safeParseJson(res: Response): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  let data: any = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }
  return { ok: res.ok, status: res.status, data, rawText };
}

interface CredentialsState {
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET_NAME: string;
  R2_ENDPOINT: string;
  R2_PUBLIC_DOMAIN: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
  CLOUDFLARE_DATABASE_ID: string;
  CLOUDFLARE_WORKER_URL: string;
  SMTP_HOST: string;
  SMTP_PORT: string;
  SMTP_USER: string;
  SMTP_PASS: string;
  SMTP_FROM: string;
}

export const CloudflareSecretsManager: React.FC = () => {
  const [formData, setFormData] = useState<CredentialsState>({
    R2_ACCOUNT_ID: '2acd3a796a735eb6444a2a9ebf71218d',
    R2_ACCESS_KEY_ID: '',
    R2_SECRET_ACCESS_KEY: '',
    R2_BUCKET_NAME: 'tonygists-smart-test-hubtonygists2gmail',
    R2_ENDPOINT: 'https://2acd3a796a735eb6444a2a9ebf71218d.r2.cloudflarestorage.com',
    R2_PUBLIC_DOMAIN: 'https://sth.tonygists.name.ng',
    CLOUDFLARE_ACCOUNT_ID: '2acd3a796a735eb6444a2a9ebf71218d',
    CLOUDFLARE_API_TOKEN: '',
    CLOUDFLARE_DATABASE_ID: '9de5ceb4-6d44-4c10-8f16-254e5c424284',
    CLOUDFLARE_WORKER_URL: 'https://sth.tonygists.name.ng',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_FROM: 'Tony Gists SmartTest Hub <system-gatekeeper@tonygists.com>'
  });

  const [maskedStatus, setMaskedStatus] = useState<Record<string, { isSet: boolean; masked: string; raw: string }>>({});
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testingR2, setTestingR2] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const fetchCredentials = async () => {
    try {
      setLoading(true);
      const headers = await getAdminAuthHeaders(false);
      const res = await fetch('/api/cloudflare/credentials', { headers });
      const { data } = await safeParseJson(res);
      if (data?.success && data?.credentials) {
        setMaskedStatus(data.credentials);
        setFormData(prev => ({
          ...prev,
          R2_ACCOUNT_ID: data.credentials.R2_ACCOUNT_ID?.raw || prev.R2_ACCOUNT_ID,
          R2_ACCESS_KEY_ID: data.credentials.R2_ACCESS_KEY_ID?.raw || prev.R2_ACCESS_KEY_ID,
          R2_SECRET_ACCESS_KEY: data.credentials.R2_SECRET_ACCESS_KEY?.raw || prev.R2_SECRET_ACCESS_KEY,
          R2_BUCKET_NAME: data.credentials.R2_BUCKET_NAME?.raw || prev.R2_BUCKET_NAME,
          R2_ENDPOINT: data.credentials.R2_ENDPOINT?.raw || prev.R2_ENDPOINT,
          R2_PUBLIC_DOMAIN: data.credentials.R2_PUBLIC_DOMAIN?.raw || prev.R2_PUBLIC_DOMAIN,
          CLOUDFLARE_ACCOUNT_ID: data.credentials.CLOUDFLARE_ACCOUNT_ID?.raw || prev.CLOUDFLARE_ACCOUNT_ID,
          CLOUDFLARE_API_TOKEN: data.credentials.CLOUDFLARE_API_TOKEN?.raw || prev.CLOUDFLARE_API_TOKEN,
          CLOUDFLARE_DATABASE_ID: data.credentials.CLOUDFLARE_DATABASE_ID?.raw || prev.CLOUDFLARE_DATABASE_ID,
          CLOUDFLARE_WORKER_URL: data.credentials.CLOUDFLARE_WORKER_URL?.raw || prev.CLOUDFLARE_WORKER_URL,
          SMTP_HOST: data.credentials.SMTP_HOST?.raw || prev.SMTP_HOST,
          SMTP_PORT: data.credentials.SMTP_PORT?.raw || prev.SMTP_PORT,
          SMTP_USER: data.credentials.SMTP_USER?.raw || prev.SMTP_USER,
          SMTP_PASS: data.credentials.SMTP_PASS?.raw || prev.SMTP_PASS,
          SMTP_FROM: data.credentials.SMTP_FROM?.raw || prev.SMTP_FROM,
        }));
      }
    } catch (err: any) {
      console.error('Failed to load credentials:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCredentials();
  }, []);

  const handleChange = (field: keyof CredentialsState, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const toggleShowSecret = (field: string) => {
    setShowSecrets(prev => ({ ...prev, [field]: !prev[field] }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setSaveMessage(null);
      const headers = await getAdminAuthHeaders(true);
      const res = await fetch('/api/cloudflare/credentials', {
        method: 'POST',
        headers,
        body: JSON.stringify(formData)
      });
      const { ok, status, data } = await safeParseJson(res);
      if (ok && data?.success) {
        setSaveMessage({
          type: 'success',
          text: data.message || 'Credentials successfully saved and activated in runtime memory!'
        });
        await fetchCredentials();
      } else {
        setSaveMessage({
          type: 'error',
          text: data?.error || data?.message || `Failed to save credentials (HTTP ${status})`
        });
      }
    } catch (err: any) {
      setSaveMessage({
        type: 'error',
        text: err.message || 'Error communicating with server'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestR2 = async () => {
    try {
      setTestingR2(true);
      setTestResult(null);
      const headers = await getAdminAuthHeaders(true);
      const res = await fetch('/api/cloudflare/test-r2', { method: 'POST', headers });
      const { ok, status, data } = await safeParseJson(res);
      setTestResult({
        success: Boolean(ok && data?.success),
        message:
          data?.message ||
          data?.error ||
          (ok ? 'R2 Connection verified!' : `R2 check failed (HTTP ${status})`)
      });
    } catch (err: any) {
      setTestResult({
        success: false,
        message: 'Network error verifying R2: ' + (err.message || String(err))
      });
    } finally {
      setTestingR2(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
      {/* Header */}
      <div className="p-6 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-orange-500/20 text-orange-400 rounded-lg border border-orange-500/30">
              <Key className="w-4 h-4" />
            </span>
            <h3 className="text-base font-black tracking-tight text-white">
              Cloudflare, R2 & Platform Secrets Configuration
            </h3>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
            Enter your Cloudflare account keys, R2 tokens, and SMTP credentials below. Values are saved directly to <code>/.env</code> in your root workspace and activated in runtime memory without restarting.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchCredentials}
            disabled={loading}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 text-white transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>

          <button
            type="button"
            onClick={handleTestR2}
            disabled={testingR2}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-orange-500/80 hover:bg-orange-500 text-white transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <Cloud className={`w-3.5 h-3.5 ${testingR2 ? 'animate-spin' : ''}`} />
            <span>{testingR2 ? 'Testing R2...' : 'Test R2 S3 Connection'}</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {saveMessage && (
        <div className={`p-4 border-b text-xs flex items-center gap-2 ${
          saveMessage.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-rose-50 text-rose-800 border-rose-200'
        }`}>
          {saveMessage.type === 'success' ? (
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{saveMessage.text}</span>
        </div>
      )}

      {testResult && (
        <div className={`p-4 border-b text-xs flex items-center gap-2 ${
          testResult.success
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : 'bg-amber-50 text-amber-800 border-amber-200'
        }`}>
          {testResult.success ? (
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          )}
          <span>{testResult.message}</span>
        </div>
      )}

      {/* Form Content */}
      <form onSubmit={handleSave} className="p-6 space-y-6">
        {/* Section 1: Cloudflare R2 Storage */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-orange-500" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                1. Cloudflare R2 Object Storage (S3-Compatible API)
              </h4>
            </div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              maskedStatus.R2_SECRET_ACCESS_KEY?.isSet
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-amber-100 text-amber-700'
            }`}>
              {maskedStatus.R2_SECRET_ACCESS_KEY?.isSet ? 'Configured' : 'Needs Key'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 Account ID <span className="text-slate-400 font-normal">(Cloudflare Account ID)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. 7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d"
                value={formData.R2_ACCOUNT_ID}
                onChange={e => handleChange('R2_ACCOUNT_ID', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
              />
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Found on Cloudflare Dashboard sidebar under Account ID
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 Bucket Name
              </label>
              <input
                type="text"
                placeholder="tonygists-smart-test-hubtonygists2gmail"
                value={formData.R2_BUCKET_NAME}
                onChange={e => handleChange('R2_BUCKET_NAME', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 Access Key ID
              </label>
              <input
                type="text"
                placeholder="e.g. 5d94e2a1b3c8f7e6d5c4b3a2"
                value={formData.R2_ACCESS_KEY_ID}
                onChange={e => handleChange('R2_ACCESS_KEY_ID', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 Secret Access Key
              </label>
              <div className="relative">
                <input
                  type={showSecrets.R2_SECRET_ACCESS_KEY ? 'text' : 'password'}
                  placeholder="Enter R2 S3 Secret Token"
                  value={formData.R2_SECRET_ACCESS_KEY}
                  onChange={e => handleChange('R2_SECRET_ACCESS_KEY', e.target.value)}
                  className="w-full pr-10 px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
                />
                <button
                  type="button"
                  onClick={() => toggleShowSecret('R2_SECRET_ACCESS_KEY')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showSecrets.R2_SECRET_ACCESS_KEY ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 Public Delivery Domain
              </label>
              <input
                type="text"
                placeholder="https://sth.tonygists.name.ng"
                value={formData.R2_PUBLIC_DOMAIN}
                onChange={e => handleChange('R2_PUBLIC_DOMAIN', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                R2 S3 API Endpoint <span className="text-slate-400 font-normal">(Auto-calculated if empty)</span>
              </label>
              <input
                type="text"
                placeholder="https://<ACCOUNT_ID>.r2.cloudflarestorage.com"
                value={formData.R2_ENDPOINT}
                onChange={e => handleChange('R2_ENDPOINT', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 bg-slate-50/50"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Cloudflare D1 & Worker Configuration */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-500" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                2. Cloudflare D1 Database & Workers Settings
              </h4>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
              Active
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cloudflare API Token
              </label>
              <div className="relative">
                <input
                  type={showSecrets.CLOUDFLARE_API_TOKEN ? 'text' : 'password'}
                  placeholder="Enter Cloudflare API Token (Workers, D1 & R2)"
                  value={formData.CLOUDFLARE_API_TOKEN}
                  onChange={e => handleChange('CLOUDFLARE_API_TOKEN', e.target.value)}
                  className="w-full pr-10 px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-slate-50/50"
                />
                <button
                  type="button"
                  onClick={() => toggleShowSecret('CLOUDFLARE_API_TOKEN')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showSecrets.CLOUDFLARE_API_TOKEN ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                D1 Database ID / Name
              </label>
              <input
                type="text"
                placeholder="tonygists-sth-db-production"
                value={formData.CLOUDFLARE_DATABASE_ID}
                onChange={e => handleChange('CLOUDFLARE_DATABASE_ID', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cloudflare Worker API URL
              </label>
              <input
                type="text"
                placeholder="https://sth.tonygists.name.ng"
                value={formData.CLOUDFLARE_WORKER_URL}
                onChange={e => handleChange('CLOUDFLARE_WORKER_URL', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cloudflare Account ID
              </label>
              <input
                type="text"
                placeholder="e.g. 7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d"
                value={formData.CLOUDFLARE_ACCOUNT_ID}
                onChange={e => handleChange('CLOUDFLARE_ACCOUNT_ID', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 bg-slate-50/50"
              />
            </div>
          </div>
        </div>

        {/* Section 3: SMTP Email Notifications */}
        <div className="space-y-4 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-emerald-600" />
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                3. SMTP Mail Gateway (Verification & PIN Delivery)
              </h4>
            </div>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
              maskedStatus.SMTP_PASS?.isSet
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-amber-100 text-amber-700'
            }`}>
              {maskedStatus.SMTP_PASS?.isSet ? 'Configured' : 'Needs Password'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                SMTP Server Host
              </label>
              <input
                type="text"
                placeholder="smtp.gmail.com"
                value={formData.SMTP_HOST}
                onChange={e => handleChange('SMTP_HOST', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                SMTP Port
              </label>
              <input
                type="text"
                placeholder="587"
                value={formData.SMTP_PORT}
                onChange={e => handleChange('SMTP_PORT', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-slate-50/50"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Sender Email (Username)
              </label>
              <input
                type="text"
                placeholder="tonygists2@gmail.com"
                value={formData.SMTP_USER}
                onChange={e => handleChange('SMTP_USER', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-slate-50/50"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                SMTP Password / Google App Password (16 Characters)
              </label>
              <div className="relative">
                <input
                  type={showSecrets.SMTP_PASS ? 'text' : 'password'}
                  placeholder="e.g. abcd efgh ijkl mnop"
                  value={formData.SMTP_PASS}
                  onChange={e => handleChange('SMTP_PASS', e.target.value)}
                  className="w-full pr-10 px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-slate-50/50"
                />
                <button
                  type="button"
                  onClick={() => toggleShowSecret('SMTP_PASS')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showSecrets.SMTP_PASS ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Sender Display Name
              </label>
              <input
                type="text"
                placeholder='Tony Gists SmartTest Hub <system-gatekeeper@tonygists.com>'
                value={formData.SMTP_FROM}
                onChange={e => handleChange('SMTP_FROM', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 bg-slate-50/50"
              />
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Credentials written to <code>/.env</code> in project root and active in server memory.
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl text-xs font-black bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving to .env...' : 'Save & Activate Credentials'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default CloudflareSecretsManager;
