import React, { useState, useEffect } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db, doc, getDoc, setDoc, collection, addDoc, onSnapshot, query, where, getDocs } from './firebase';
import { CBTUser, isSuperAdminEmail, enforceCanonicalUserRole } from './types';
import SignupLogin from './components/SignupLogin';
import AdminPanel from './components/AdminPanel';
import StudentPortal from './components/StudentPortal';
import StaffPortal from './components/StaffPortal';
import LiveChatWidget from './components/LiveChatWidget';
import CertificateVerification from './components/CertificateVerification';
import ReceiptVerification from './components/ReceiptVerification';
import ExamEnrollment from './components/ExamEnrollment';
import QuestionSubmission from './components/QuestionSubmission';
import CbtRegistration from './components/CbtRegistration';
import { ClassroomJoinScreen } from './components/classroom/ClassroomJoinScreen';
import { RefreshCw } from 'lucide-react';
import { parseRoute, navigateTo } from './utils/router';
import { getCanonicalUser, canAccessStaff } from './utils/staffUtils';
import { getAuthHeaders } from './services/firestore-adapter';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicTopicLandingPage, NotFoundPage } from './components/PublicSeoSections';
import { applySeoMetadata, getPublicSeoForLocation, syncSeoVerificationMetaTags } from './utils/seo';

export default function App() {
  const [currentUser, setCurrentUser] = useState<CBTUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  const params = new URLSearchParams(window.location.search);
  const verifyCertId = params.get('verifyCert') || params.get('verify');
  const verifyReceiptRef = params.get('verifyReceipt');
  const verifyReceiptCode = params.get('code') || '';

  // Handle URL change events (popstate and custom navigation)
  useEffect(() => {
    const handleUrlChange = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('popstate', handleUrlChange);
    return () => window.removeEventListener('popstate', handleUrlChange);
  }, []);

  // Synchronize document title, canonical URL, OpenGraph, and robots directives per route
  useEffect(() => {
    const meta = getPublicSeoForLocation(currentPath, window.location.search);
    applySeoMetadata(meta);
  }, [currentPath, currentUser]);

  // Load optional search engine verification meta tokens configured on backend
  useEffect(() => {
    fetch('/api/seo/meta')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          syncSeoVerificationMetaTags(data.googleSiteVerification, data.bingSiteVerification);
        }
      })
      .catch(() => {});
  }, []);

  // Enforce role-based and unauthenticated route access protection whenever user or path changes
  useEffect(() => {
    if (loading) return;

    const route = parseRoute(currentPath);

    // If viewing a classroom directly, allow public/guest access
    if (route.portal === 'classroom') {
      return;
    }

    const POST_LOGIN_REDIRECT_KEY = 'sth_post_login_redirect';

    if (!currentUser) {
      // Save intended protected portal path + query string before redirecting to login
      if (route.portal === 'admin' || route.portal === 'staff' || route.portal === 'student') {
        try {
          const intended = `${window.location.pathname}${window.location.search || ''}`;
          sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, intended);
        } catch {
          // Ignore storage restriction
        }
        navigateTo('/', { replace: true });
      }
      return;
    }

    const effectiveRole = isSuperAdminEmail(currentUser.email) ? 'admin' : currentUser.role;

    const consumeSavedRedirect = (expectedPortal: 'admin' | 'staff' | 'student'): string | null => {
      try {
        const saved = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
        if (!saved) return null;
        const parsedSaved = parseRoute(saved);
        if (parsedSaved.portal === expectedPortal) {
          sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
          return saved;
        }
      } catch {
        // Ignore
      }
      return null;
    };

    if (effectiveRole === 'admin') {
      if (route.portal !== 'admin') {
        const savedTarget = consumeSavedRedirect('admin') || '/admin/dashboard';
        navigateTo(savedTarget, { replace: true });
      } else {
        try { sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY); } catch {}
      }
    } else if (effectiveRole === 'staff') {
      if (route.portal !== 'staff') {
        const savedTarget = consumeSavedRedirect('staff') || '/staff/dashboard';
        navigateTo(savedTarget, { replace: true });
      } else {
        try { sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY); } catch {}
      }
    } else if (effectiveRole === 'student') {
      if (route.portal !== 'student') {
        const savedTarget = consumeSavedRedirect('student') || '/student/dashboard';
        navigateTo(savedTarget, { replace: true });
      } else {
        try { sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY); } catch {}
      }
    }
  }, [currentUser, currentPath, loading]);

  useEffect(() => {
    const handleAuthExpired = async () => {
      localStorage.removeItem('cbt_user');
      localStorage.removeItem('cbt_pin_session_token');
      sessionStorage.setItem('auth_error', 'Your session has expired or requires re-authentication. Please sign in again.');
      await signOut(auth).catch(() => {});
      setCurrentUser(null);
      setLoading(false);
    };

    window.addEventListener('sth:auth-expired', handleAuthExpired);

    // Listen to real-time auth changes
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        localStorage.removeItem('cbt_pin_session_token');
        let explicitAuthDenial = false;
        try {
          const email = (firebaseUser.email || '').toLowerCase().trim();
          let idToken = await firebaseUser.getIdToken().catch(() => '');
          if (!idToken) {
            idToken = await firebaseUser.getIdToken(true).catch(() => '');
          }
          let userData: CBTUser | null = null;
          let deletedByAdmin = false;
          let syncErrorMessage = '';

          // 1. Authoritative server-side profile sync (checks users, students, staff, firebaseUid, email, and tombstones)
          try {
            const syncRes = await fetch('/api/auth/sync-profile', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
              },
              body: JSON.stringify({
                uid: firebaseUser.uid,
                email,
                displayName: firebaseUser.displayName || ''
              })
            });
            const syncJson = await syncRes.json().catch(() => null);
            if (syncRes.ok && syncJson) {
              deletedByAdmin = Boolean(syncJson?.deletedByAdmin);
              if (syncJson?.exists && syncJson?.user) {
                userData = enforceCanonicalUserRole({
                  ...syncJson.user,
                  uid: syncJson.user.uid || syncJson.user.id || firebaseUser.uid,
                  firebaseUid: firebaseUser.uid
                });
              }
            } else {
              if (syncRes.status === 401 || syncRes.status === 403) {
                explicitAuthDenial = true;
              }
              syncErrorMessage = syncJson?.error || `Authentication sync failed (HTTP ${syncRes.status}).`;
            }
          } catch (syncErr: any) {
            syncErrorMessage = syncErr?.message || 'Authentication sync unreachable.';
            console.warn('[AUTH SYNC] Falling back to client canonical lookup:', syncErr);
          }

          if (explicitAuthDenial && !isSuperAdminEmail(email)) {
            throw new Error(syncErrorMessage || 'Authentication denied by server.');
          }

          // 2. Client canonical fallback if sync-profile returned nothing and not deleted
          if (!userData && !deletedByAdmin && email) {
            const canonical = await getCanonicalUser(db, email);
            if (canonical) {
              userData = enforceCanonicalUserRole({
                ...canonical.data,
                name: canonical.name,
                email,
                role: isSuperAdminEmail(email) ? 'admin' : canonical.role,
                approvalStatus: isSuperAdminEmail(email) ? 'approved' : canonical.approvalStatus,
                uid: canonical.uid || firebaseUser.uid,
                firebaseUid: firebaseUser.uid
              });
            }
          }

          if (!userData && !deletedByAdmin && syncErrorMessage && !isSuperAdminEmail(email)) {
            throw new Error(syncErrorMessage);
          }

          if (userData) {
            userData = enforceCanonicalUserRole({ ...userData, email: email || userData.email });
            // Check dynamic approvalStatus before logging them in
            if (!isSuperAdminEmail(email) && (userData.approvalStatus === 'pending' || userData.approvalStatus === 'declined' || userData.approvalStatus === 'rejected' || userData.approvalStatus === 'terminated')) {
              localStorage.removeItem('cbt_user');
              sessionStorage.clear();

              let errMsg = 'Access Terminated: Your approval status was changed to "pending" by the administrator.';
              if (userData.approvalStatus === 'pending') {
                errMsg = 'Account Pending Approval: Your profile has been registered but is currently awaiting review by the Super Admin.';
              } else if (userData.approvalStatus === 'rejected' || userData.approvalStatus === 'declined') {
                errMsg = 'Access Denied: Your registration was declined by the administrator.';
              } else if (userData.approvalStatus === 'terminated') {
                errMsg = 'Access Terminated: Your account has been terminated by the administrator.';
              }
              sessionStorage.setItem('auth_error', errMsg);

              await signOut(auth);
              setCurrentUser(null);
              setLoading(false);
              return;
            }

            // Preserve canonical record and link Firebase UID without overwriting regNumber or role
            const canonicalDocId = userData.uid || firebaseUser.uid;
            await setDoc(doc(db, 'users', canonicalDocId), {
              ...userData,
              firebaseUid: firebaseUser.uid
            }, { merge: true }).catch(() => {});

            localStorage.setItem('cbt_user', JSON.stringify(userData));
            setCurrentUser(userData);
          } else if (isSuperAdminEmail(email)) {
            const userRef = doc(db, 'users', firebaseUser.uid);
            const localUser: CBTUser = {
              uid: firebaseUser.uid,
              name: firebaseUser.displayName || 'Tony Gists (Super Admin)',
              email,
              role: 'admin',
              approvalStatus: 'approved',
              joinedAt: new Date().toISOString(),
              regNumber: 'TG/ADMIN/012',
              department: 'STUDENT AFFAIRS'
            };

            await setDoc(userRef, localUser, { merge: true });
            localStorage.setItem('cbt_user', JSON.stringify(localUser));
            setCurrentUser(localUser);
          } else {
            // Only show deletion message if verified tombstone exists
            localStorage.removeItem('cbt_user');
            sessionStorage.clear();
            if (deletedByAdmin) {
              sessionStorage.setItem('auth_error', "Profile Doesn't Exist: Your dashboard session has been terminated because this account was deleted by the administrator.");
              sessionStorage.setItem('auth_info', "If you believe this is an error, please reach out to the Super Admin (tonygists@gmail.com) for assistance.");
            }
            await signOut(auth).catch(() => {});
            setCurrentUser(null);
          }
        } catch (err: any) {
          console.error("Error reading auth profile:", err);
          const email = (firebaseUser.email || '').toLowerCase();
          if (explicitAuthDenial && !isSuperAdminEmail(email)) {
            localStorage.removeItem('cbt_user');
            localStorage.removeItem('cbt_pin_session_token');
            sessionStorage.setItem('auth_error', err?.message || 'Session authentication failed. Please sign in again.');
            await signOut(auth).catch(() => {});
            setCurrentUser(null);
            setLoading(false);
            return;
          }
          const cached = localStorage.getItem('cbt_user');
          if (cached) {
            try {
              const parsed = enforceCanonicalUserRole(JSON.parse(cached));
              if ((parsed.email || '').toLowerCase().trim() === email || !email) {
                localStorage.setItem('cbt_user', JSON.stringify(parsed));
                setCurrentUser(parsed);
              } else {
                localStorage.removeItem('cbt_user');
                setCurrentUser(null);
              }
            } catch {
              localStorage.removeItem('cbt_user');
              setCurrentUser(null);
            }
          } else if (isSuperAdminEmail(email)) {
            const adminFallback: CBTUser = enforceCanonicalUserRole({
              uid: firebaseUser.uid,
              name: firebaseUser.displayName || 'Tony Gists (Super Admin)',
              email,
              role: 'admin',
              regNumber: 'TG/ADMIN/012',
              department: 'STUDENT AFFAIRS',
              approvalStatus: 'approved',
              joinedAt: new Date().toISOString()
            });
            localStorage.setItem('cbt_user', JSON.stringify(adminFallback));
            setCurrentUser(adminFallback);
          }
        }
      } else {
        const cached = localStorage.getItem('cbt_user');
        const activePinToken = localStorage.getItem('cbt_pin_session_token');
        if (cached && activePinToken) {
          try {
            const parsedRaw = JSON.parse(cached) as CBTUser & { registeredMethod?: string };
            const parsed = enforceCanonicalUserRole(parsedRaw);
            const isPinSession =
              Boolean(parsed.uid && parsed.uid.startsWith('pin_user_')) ||
              parsed.registeredMethod === 'reg_pin' ||
              Boolean(activePinToken);
            if (isPinSession) {
              try {
                const statusRes = await fetch('/api/auth/session-status', {
                  headers: { Authorization: `Bearer ${activePinToken}` }
                });
                if (statusRes.status === 401 || statusRes.status === 403) {
                  localStorage.removeItem('cbt_user');
                  localStorage.removeItem('cbt_pin_session_token');
                  sessionStorage.setItem('auth_error', 'Your session has expired or needs re-authentication. Please sign in again.');
                  setCurrentUser(null);
                } else if (statusRes.ok) {
                  const statusData = await statusRes.json().catch(() => null);
                  if (statusData?.deletedByAdmin) {
                    localStorage.removeItem('cbt_user');
                    localStorage.removeItem('cbt_pin_session_token');
                    sessionStorage.setItem('auth_error', "Profile Doesn't Exist: Your dashboard session has been terminated because this account was deleted by the administrator.");
                    setCurrentUser(null);
                  } else if (statusData?.exists && statusData?.user) {
                    const st = String(statusData.user.approvalStatus || 'approved').toLowerCase();
                    if (!isSuperAdminEmail(statusData.user.email) && (st === 'pending' || st === 'declined' || st === 'rejected' || st === 'terminated')) {
                      localStorage.removeItem('cbt_user');
                      localStorage.removeItem('cbt_pin_session_token');
                      sessionStorage.setItem('auth_error', `Access denied: account status is "${st}".`);
                      setCurrentUser(null);
                    } else {
                      const verifiedUser = enforceCanonicalUserRole({
                        ...parsed,
                        ...statusData.user,
                        uid: statusData.user.uid || statusData.user.id || parsed.uid
                      });
                      localStorage.setItem('cbt_user', JSON.stringify(verifiedUser));
                      setCurrentUser(verifiedUser);
                    }
                  } else {
                    localStorage.setItem('cbt_user', JSON.stringify(parsed));
                    setCurrentUser(parsed);
                  }
                } else {
                  localStorage.setItem('cbt_user', JSON.stringify(parsed));
                  setCurrentUser(parsed);
                }
              } catch {
                // Keep cached PIN session only on transient offline error when token exists
                localStorage.setItem('cbt_user', JSON.stringify(parsed));
                setCurrentUser(parsed);
              }
            } else {
              localStorage.removeItem('cbt_user');
              localStorage.removeItem('cbt_pin_session_token');
              setCurrentUser(null);
            }
          } catch {
            localStorage.removeItem('cbt_user');
            localStorage.removeItem('cbt_pin_session_token');
            setCurrentUser(null);
          }
        } else {
          if (cached && !activePinToken) {
            localStorage.removeItem('cbt_user');
            sessionStorage.setItem('auth_error', 'Your previous session expired or was not signed. Please sign in again.');
          }
          setCurrentUser(null);
        }
      }
      setLoading(false);
    });

    return () => {
      window.removeEventListener('sth:auth-expired', handleAuthExpired);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!currentUser) return;

    // Do not run deletion polling on simulated demo or local PIN accounts
    if (currentUser.uid.startsWith('demo_') || currentUser.uid.startsWith('pin_user_')) return;

    const userRef = doc(db, 'users', currentUser.uid);
    const unsubscribeSnapshot = onSnapshot(userRef, async (snap) => {
      if (!snap.exists()) {
        // Never terminate session unless server explicitly confirms admin deletion
        try {
          const token =
            (await auth.currentUser?.getIdToken().catch(() => '')) ||
            localStorage.getItem('cbt_pin_session_token') ||
            '';
          const statusRes = await fetch(
            `/api/auth/session-status?uid=${encodeURIComponent(currentUser.uid)}&email=${encodeURIComponent(currentUser.email || '')}`,
            {
              headers: token ? { Authorization: `Bearer ${token}` } : {}
            }
          );
          if (!statusRes.ok) {
            // Transient server/database error — keep active session intact
            return;
          }
          const statusData = await statusRes.json();

          if (statusData.exists && statusData.user) {
            const recovered: CBTUser = enforceCanonicalUserRole({
              ...currentUser,
              ...statusData.user,
              uid: statusData.user.uid || statusData.user.id || currentUser.uid
            });
            localStorage.setItem('cbt_user', JSON.stringify(recovered));
            if (recovered.uid !== currentUser.uid || recovered.role !== currentUser.role) {
              setCurrentUser(recovered);
            }
            return;
          }

          if (statusData.deletedByAdmin && !isSuperAdminEmail(currentUser.email)) {
            console.warn("Active user profile confirmed deleted by administrator.");
            sessionStorage.setItem('auth_error', "Profile Doesn't Exist: Your dashboard session has been terminated because this account was deleted by the administrator.");
            sessionStorage.setItem('auth_info', "If you believe this is an error, please reach out to the Super Admin (tonygists@gmail.com) for assistance.");
            localStorage.removeItem('cbt_user');
            localStorage.removeItem('cbt_pin_session_token');
            await signOut(auth).catch(() => {});
            setCurrentUser(null);
          }
        } catch (verifyErr) {
          console.warn("Session status verification skipped due to network error:", verifyErr);
        }
      } else {
        const data = snap.data() as CBTUser;
        // Self-heal canonical role if a stale record for a known account has the wrong role/regNumber
        const healed = enforceCanonicalUserRole({ ...data, email: data.email || currentUser.email, uid: data.uid || currentUser.uid });
        if (healed.role !== data.role || healed.regNumber !== data.regNumber || healed.role !== currentUser.role) {
          await setDoc(userRef, healed, { merge: true }).catch(() => {});
          localStorage.setItem('cbt_user', JSON.stringify(healed));
          setCurrentUser(healed);
        }
        // Also handle real-time status shifts (e.g., approved -> pending/declined) set by admin
        if (!isSuperAdminEmail(currentUser.email) && (data.approvalStatus === 'pending' || data.approvalStatus === 'declined' || data.approvalStatus === 'rejected' || data.approvalStatus === 'terminated')) {
          console.warn("Active user profile status changed.");
          
          let errMsg = `Access Terminated: Your approval status was changed to "${data.approvalStatus || 'pending'}" by the administrator.`;
          if (data.approvalStatus === 'pending') {
            errMsg = 'Account Pending Approval: Your profile has been registered but is currently awaiting review by the Super Admin.';
          } else if (data.approvalStatus === 'rejected' || data.approvalStatus === 'declined') {
            errMsg = 'Access Denied: Your registration was declined by the administrator.';
          } else if (data.approvalStatus === 'terminated') {
            errMsg = 'Access Terminated: Your account has been terminated by the administrator.';
          }
          sessionStorage.setItem('auth_error', errMsg);
          
          localStorage.removeItem('cbt_user');
          localStorage.removeItem('cbt_pin_session_token');
          await signOut(auth).catch(() => {});
          setCurrentUser(null);
        }
      }
    }, (error) => {
      console.error("User profile status real-time stream failed:", error);
    });

    return () => unsubscribeSnapshot();
  }, [currentUser]);

  const handleAuthSuccess = (rawUserData: CBTUser) => {
    const userData = enforceCanonicalUserRole(rawUserData);
    localStorage.setItem('cbt_user', JSON.stringify(userData));
    setCurrentUser(userData);

    const isSignup = userData.joinedAt ? (new Date().getTime() - new Date(userData.joinedAt).getTime() < 30000) : false;

    if (isSignup) {
      // Dispatch Welcome / Signup Email
      getAuthHeaders(true)
        .then((headers) =>
          fetch('/api/auth/notify-email', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              email: userData.email,
              name: userData.name,
              type: 'signup',
              regNumber: userData.regNumber || 'N/A',
              role: userData.role,
              department: userData.department || '',
              idempotencyKey: `signup_${userData.uid}`
            })
          })
        )
        .catch((e) => console.error("Error triggering AuthSuccess signup notification email:", e));

      addDoc(collection(db, 'notifications'), {
        title: "🎉 Welcome to Tony Gists SmartTest Hub!",
        message: `Welcome ${userData.name}! Your academic profile has been successfully compiled and registered. Your assigned Reg Number is ${userData.regNumber || 'Pending'}.`,
        recipientId: userData.uid,
        recipientName: userData.name,
        recipientEmail: userData.email,
        senderId: 'system-gatekeeper',
        senderEmail: 'tonygists@gmail.com',
        createdAt: new Date().toISOString(),
        readBy: []
      }).catch((e) => console.error("Error creating in-app custom event notification:", e));
    } else {
      // Verified Successful User Login: Check session-level deduplication to prevent duplicate alerts
      const sessionDedupKey = `sth_login_alert_${userData.uid}`;
      const existingSessionAlert = sessionStorage.getItem(sessionDedupKey);

      if (!existingSessionAlert) {
        const loginSessionId = `login_${userData.uid}_${Date.now()}`;
        sessionStorage.setItem(sessionDedupKey, loginSessionId);

        getAuthHeaders(true)
          .then((headers) =>
            fetch('/api/auth/login-alert', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                email: userData.email,
                name: userData.name,
                role: userData.role,
                loginTime: new Date().toISOString(),
                loginSessionId,
                deviceInfo: `${navigator.userAgent || 'Web Browser'}`,
                regNumber: userData.regNumber || 'N/A',
                department: userData.department || 'N/A'
              })
            })
          )
          .then(async (res) => {
            const data = await res.json().catch(() => ({}));
            if (data.duplicatePrevented) {
              console.info('[AUTH LOGIN ALERT] Duplicate alert prevented by backend cache.');
            } else if (data.success) {
              console.log('[AUTH LOGIN ALERT] New login alert dispatched via SMTP:', data.message);
            }
          })
          .catch((e) => console.error("Error triggering login-alert email:", e));
      }
    }

    // Check if there is a pending classroom or other redirect saved before auth
    const authRedirect = localStorage.getItem('tg_auth_redirect');
    if (authRedirect) {
      localStorage.removeItem('tg_auth_redirect');
      navigateTo(authRedirect);
      return;
    }

    const route = parseRoute(window.location.pathname);
    if (route.portal === 'classroom') {
      return; // Keep user on their target classroom
    }

    if (userData.role === 'admin' && route.portal !== 'admin') {
      navigateTo('/admin/dashboard');
    } else if (userData.role === 'staff' && route.portal !== 'staff') {
      navigateTo('/staff/dashboard');
    } else if (userData.role === 'student' && route.portal !== 'student') {
      navigateTo('/student/dashboard');
    }
  };

  const handleLogout = async () => {
    try {
      localStorage.removeItem('cbt_user');
      localStorage.removeItem('cbt_pin_session_token');
      localStorage.removeItem('tg_auth_redirect');
      sessionStorage.clear();

      // Clear all document cookies if any exist
      try {
        const cookies = document.cookie.split(";");
        for (let i = 0; i < cookies.length; i++) {
          const cookie = cookies[i];
          const eqPos = cookie.indexOf("=");
          const name = eqPos > -1 ? cookie.substr(0, eqPos).trim() : cookie.trim();
          document.cookie = name + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/";
          document.cookie = name + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=" + window.location.hostname;
        }
      } catch (cookieErr) {
        console.warn("Could not clear cookies:", cookieErr);
      }

      await signOut(auth);
      setCurrentUser(null);
      navigateTo('/', { replace: true });
    } catch (err) {
      console.error("Logout failed:", err);
      // Ensure storage and local state are cleared even if network sign-out throws
      localStorage.removeItem('cbt_user');
      localStorage.removeItem('cbt_pin_session_token');
      localStorage.removeItem('tg_auth_redirect');
      sessionStorage.clear();
      setCurrentUser(null);
      navigateTo('/', { replace: true });
    }
  };

  if (verifyCertId) {
    return (
      <CertificateVerification 
        certId={verifyCertId} 
        onClose={() => {
          window.location.href = window.location.origin;
        }} 
      />
    );
  }

  if (verifyReceiptRef) {
    return (
      <ReceiptVerification
        reference={verifyReceiptRef}
        code={verifyReceiptCode}
        onClose={() => {
          window.location.href = window.location.origin;
        }}
      />
    );
  }

  if (params.get('page') === 'enrollment') {
    return (
      <ExamEnrollment 
        currentUser={currentUser} 
        onClose={() => {
          window.location.href = window.location.origin;
        }} 
      />
    );
  }

  if (params.get('page') === 'cbt-registration') {
    return (
      <CbtRegistration 
        currentUser={currentUser} 
        onClose={() => {
          window.location.href = window.location.origin;
        }} 
      />
    );
  }

  if (params.get('page') === 'question-submission') {
    return (
      <QuestionSubmission 
        currentUser={currentUser} 
        onClose={() => {
          window.location.href = window.location.origin;
        }} 
      />
    );
  }

  const currentRoute = parseRoute(currentPath);
  const classroomIdParam = currentRoute.portal === 'classroom' 
    ? (currentRoute.id || '')
    : (params.get('classroom') || params.get('classroomId') || (currentPath.startsWith('/classroom/') ? currentPath.replace('/classroom/', '') : null));

  if (currentRoute.portal === 'classroom' || classroomIdParam) {
    return (
      <ClassroomJoinScreen 
        classroomId={classroomIdParam || currentRoute.id || ''} 
        currentUser={currentUser} 
        onBack={() => {
          if (currentUser?.role === 'admin') {
            navigateTo('/admin/dashboard');
          } else if (currentUser?.role === 'staff') {
            navigateTo('/staff/dashboard');
          } else if (currentUser?.role === 'student') {
            navigateTo('/student/dashboard');
          } else {
            navigateTo('/');
          }
        }} 
      />
    );
  }

  if (loading) {
    return (
      <div id="app-loading-screen" className="min-h-screen bg-neutral-100 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <RefreshCw className="h-10 w-10 text-violet-900 animate-spin mx-auto" />
          <h2 className="text-sm font-semibold text-violet-950">Tonygists Smart Test Hub</h2>
          <p className="text-xs text-neutral-500 font-mono">Initializing academic workspace security...</p>
        </div>
      </div>
    );
  }

  if (!currentUser && currentRoute.portal === 'public') {
    if (
      currentRoute.section === 'about' ||
      currentRoute.section === 'cbt-practice' ||
      currentRoute.section === 'practical-exams' ||
      currentRoute.section === 'nigerian-exams' ||
      currentRoute.section === 'faq' ||
      currentRoute.section === 'contact' ||
      currentRoute.section === 'privacy-policy' ||
      currentRoute.section === 'terms'
    ) {
      return <PublicTopicLandingPage section={currentRoute.section} />;
    }
  }

  if (!currentUser && currentRoute.portal === 'not_found') {
    return <NotFoundPage requestedPath={currentPath} />;
  }

  return (
    <div className="App selection:bg-neutral-900 selection:text-white" id="app-viewport">
      <ErrorBoundary>
        {currentUser ? (
          (currentUser.role === 'admin' || isSuperAdminEmail(currentUser.email)) ? (
            <AdminPanel adminUser={enforceCanonicalUserRole(currentUser)} onLogout={handleLogout} />
          ) : currentUser.role === 'staff' ? (
            <StaffPortal staffUser={enforceCanonicalUserRole(currentUser)} onLogout={handleLogout} />
          ) : (
            <StudentPortal studentUser={enforceCanonicalUserRole(currentUser)} onLogout={handleLogout} />
          )
        ) : (
          <SignupLogin onAuthSuccess={handleAuthSuccess} />
        )}
      </ErrorBoundary>
      <LiveChatWidget currentUser={currentUser} />
    </div>
  );
}
