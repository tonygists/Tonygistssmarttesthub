/**
 * Utility for capturing client-side browser and device telemetry
 * for secure login alert emails.
 */
import { getAuthHeaders } from '../services/firestore-adapter';

export interface ClientDeviceInfo {
  browser: string;
  os: string;
  deviceType: string;
  userAgent: string;
  timezone: string;
  screenResolution: string;
}

export function getClientDeviceInfo(): ClientDeviceInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      browser: 'Standard Browser',
      os: 'Standard OS',
      deviceType: 'Device',
      userAgent: 'Unknown',
      timezone: 'UTC',
      screenResolution: 'N/A'
    };
  }

  const ua = navigator.userAgent || '';
  
  // Detect Browser
  let browser = 'Web Browser';
  if (ua.includes('Firefox')) {
    browser = 'Mozilla Firefox';
  } else if (ua.includes('SamsungBrowser')) {
    browser = 'Samsung Internet';
  } else if (ua.includes('Opera') || ua.includes('OPR')) {
    browser = 'Opera';
  } else if (ua.includes('Edge') || ua.includes('Edg')) {
    browser = 'Microsoft Edge';
  } else if (ua.includes('Chrome')) {
    browser = 'Google Chrome';
  } else if (ua.includes('Safari')) {
    browser = 'Apple Safari';
  }

  // Detect Operating System
  let os = 'Unknown OS';
  if (ua.includes('Win')) {
    os = 'Windows';
  } else if (ua.includes('Mac') && !ua.includes('iPhone') && !ua.includes('iPad')) {
    os = 'macOS';
  } else if (ua.includes('Android')) {
    os = 'Android';
  } else if (ua.includes('iPhone')) {
    os = 'iOS (iPhone)';
  } else if (ua.includes('iPad')) {
    os = 'iPadOS';
  } else if (ua.includes('Linux')) {
    os = 'Linux';
  }

  // Detect Device Category
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isTablet = /(ipad|tablet|(android(?!.*mobile))|(windows(?!.*phone)(.*touch))|kindle|playbook|silk|(puffin(?!.*(IP|AP|WP))))/i.test(ua);
  
  let deviceType = 'Desktop / Laptop';
  if (isTablet) {
    deviceType = 'Tablet';
  } else if (isMobile) {
    deviceType = 'Mobile Phone';
  }

  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (e) {
    // Ignore timezone error
  }

  let screenResolution = 'N/A';
  try {
    if (window.screen) {
      screenResolution = `${window.screen.width}x${window.screen.height}`;
    }
  } catch (e) {
    // Ignore screen error
  }

  return {
    browser,
    os,
    deviceType,
    userAgent: ua,
    timezone,
    screenResolution
  };
}

/**
 * Dispatch login alert email to the backend API
 * Ensures failure does not break the login experience, but logs clearly in console
 */
export async function sendLoginAlertEmail(params: {
  email: string;
  name?: string;
  role?: string;
  regNumber?: string;
  department?: string;
}): Promise<{ success: boolean; error?: string; provider?: string }> {
  try {
    if (!params.email || !params.email.includes('@')) {
      return { success: false, error: 'Invalid email address' };
    }

    const deviceInfo = getClientDeviceInfo();
    const loginTime = new Date().toLocaleString('en-US', {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone: deviceInfo.timezone || undefined
    });

    const authHeaders = await getAuthHeaders(true);
    const response = await fetch('/api/auth/login-alert', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        email: params.email.trim().toLowerCase(),
        name: params.name || 'User',
        role: params.role || 'student',
        regNumber: params.regNumber || '',
        department: params.department || '',
        loginTime,
        browser: deviceInfo.browser,
        os: deviceInfo.os,
        deviceType: deviceInfo.deviceType,
        timezone: deviceInfo.timezone,
        userAgent: deviceInfo.userAgent
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      console.warn('[LOGIN ALERT] Server returned non-ok status:', response.status, errData);
      return { success: false, error: errData.error || `HTTP ${response.status}` };
    }

    const result = await response.json();
    console.log('[LOGIN ALERT] Dispatch result:', result);
    return result;
  } catch (err: any) {
    console.error('[LOGIN ALERT] Failed to trigger login alert email:', err);
    return { success: false, error: err.message || String(err) };
  }
}
