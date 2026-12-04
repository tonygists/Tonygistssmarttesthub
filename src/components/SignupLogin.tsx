import React, { useState } from 'react';
import { 
  signInWithPopup, 
  GoogleAuthProvider,
  signOut 
} from 'firebase/auth';
import { auth, db, doc, setDoc, getDoc, collection, query, where, getDocs, runTransaction } from '../firebase';
import { GraduationCap, Chrome, HelpCircle, Shield, Award, Activity, CheckCircle } from 'lucide-react';
// @ts-ignore
import heroBannerUrl from '../assets/images/homepage_hero_banner_1788936877621.jpg';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

import { CBTUser, getSchoolPrefix, getClassCode, isSuperAdminEmail, getCanonicalRoleForKnownEmail, enforceCanonicalUserRole } from '../types';
import { saveStaffMember, syncStaffProfileOnLogin, getCanonicalUser, canAccessStaff } from '../utils/staffUtils';

interface SignupLoginProps {
  onAuthSuccess: (user: CBTUser) => void;
}

export default function SignupLogin({ onAuthSuccess }: SignupLoginProps) {
  const [activeTab, setActiveTab] = useState<'signin' | 'signup_google' | 'signup_student'>('signin');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState<'student' | 'admin' | 'staff'>('student');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [infoMessage, setInfoMessage] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPin, setLoginPin] = useState('');

  // Student Local Sign Up (No Google)
  const [studentSchoolCode, setStudentSchoolCode] = useState('');
  const [studentFullName, setStudentFullName] = useState('');
  const [studentClass, setStudentClass] = useState('JSS1');
  const [studentPin, setStudentPin] = useState('');

  // Student Login (Reg# + PIN)
  const [loginRegNumber, setLoginRegNumber] = useState('');
  const [loginStudentPin, setLoginStudentPin] = useState('');
  const [loginMethod, setLoginMethod] = useState<'google' | 'reg_pin'>('google');

  // Derive legacy state for backward compatibility
  const isLogin = activeTab === 'signin';

  React.useEffect(() => {
    const sessionErr = sessionStorage.getItem('auth_error');
    if (sessionErr) {
      setError(sessionErr);
      const sessionInfo = sessionStorage.getItem('auth_info');
      if (sessionInfo) {
        setInfoMessage(sessionInfo);
        sessionStorage.removeItem('auth_info');
      }
      sessionStorage.removeItem('auth_error');
    }
  }, []);

  const generateRegNumber = (chosenRole: 'student' | 'admin' | 'staff') => {
    const randNum = Math.floor(100000 + Math.random() * 900000); // 6 digits
    const year = new Date().getFullYear();
    if (chosenRole === 'admin') {
      return `TG/ADM/${year}/${randNum}`;
    } else if (chosenRole === 'staff') {
      return `TG/STF/${year}/${randNum}`;
    } else {
      return `TG/STU/${year}/${randNum}`;
    }
  };

  // Auto-detect and pre-register admin role if email matches workspace owner
  const handleAuthResult = async (uid: string, userEmail: string, displayName: string, isNewUser: boolean) => {
    try {
      const normalizedEmail = userEmail.toLowerCase().trim();
      const isSuperAdmin = isSuperAdminEmail(normalizedEmail);
      const userRef = doc(db, 'users', uid);

      // 1. Authoritative server-side profile sync across users, staff, and students
      let existingData: any = null;
      let deletedByAdmin = false;
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => '');
        const syncRes = await fetch('/api/auth/sync-profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {})
          },
          body: JSON.stringify({ uid, email: normalizedEmail, displayName })
        });
        if (syncRes.ok) {
          const syncJson = await syncRes.json();
          deletedByAdmin = Boolean(syncJson?.deletedByAdmin);
          if (syncJson?.exists && syncJson?.user) {
            existingData = {
              ...syncJson.user,
              uid: syncJson.user.uid || syncJson.user.id || uid,
              firebaseUid: uid
            };
          }
        }
      } catch (syncErr) {
        console.warn('[SignupLogin] Server profile sync fallback:', syncErr);
      }

      if (!existingData && !deletedByAdmin) {
        const canonical = await getCanonicalUser(db, normalizedEmail);
        if (canonical) {
          existingData = {
            ...canonical.data,
            uid: canonical.uid || uid,
            firebaseUid: uid,
            name: canonical.name,
            email: normalizedEmail,
            role: isSuperAdmin ? 'admin' : canonical.role,
            approvalStatus: isSuperAdmin ? 'approved' : canonical.approvalStatus
          };
        }
      }

      if (existingData) {
        const normalizedExisting = enforceCanonicalUserRole({
          ...existingData,
          email: normalizedEmail
        });
        // Preserve canonical role unless Super Admin email or known canonical account
        const resolvedRole: 'student' | 'admin' | 'staff' = isSuperAdmin
          ? 'admin'
          : ((normalizedExisting.role as 'student' | 'admin' | 'staff') || 'student');
        const canonicalUid = normalizedExisting.uid || uid;

        // If staff account, ensure staff profile stays synced non-destructively
        if (resolvedRole === 'staff') {
          await syncStaffProfileOnLogin(db, { uid: canonicalUid, email: normalizedEmail, displayName: normalizedExisting.name }, normalizedExisting);
        }

        // Validate approval status for non-super admins
        if (!isSuperAdmin) {
          const status = normalizedExisting.approvalStatus || 'approved';
          if (status === 'pending') {
            setError('Account Pending Approval: Your profile has been registered but is currently awaiting review by the Super Admin.');
            setInfoMessage('Please check back later or contact the super admin (tonygists@gmail.com) for account activation.');
            await signOut(auth);
            setLoading(false);
            return;
          }
          if (status === 'declined' || status === 'rejected') {
            setError('Access Denied: Your registration was declined by the administrator.');
            setInfoMessage('If you think this is an error, please reach out directly to tonygists@gmail.com.');
            await signOut(auth);
            setLoading(false);
            return;
          }
          if (status === 'terminated') {
            setError('Access Terminated: Your account has been terminated by the administrator.');
            setInfoMessage('Please contact the super admin (tonygists@gmail.com) if you think this is an error.');
            await signOut(auth);
            setLoading(false);
            return;
          }
        }

        // Link Firebase UID onto canonical record without deleting or mutating regNumber/role
        const canonicalRef = doc(db, 'users', canonicalUid);
        const profileToSave = enforceCanonicalUserRole({
          ...normalizedExisting,
          uid: canonicalUid,
          firebaseUid: uid,
          email: normalizedEmail,
          name: normalizedExisting.name || displayName || normalizedEmail.split('@')[0],
          role: resolvedRole
        });
        await setDoc(canonicalRef, profileToSave, { merge: true }).catch((writeErr) => {
          console.warn('[SignupLogin] Non-fatal profile merge warning:', writeErr);
        });

        onAuthSuccess(enforceCanonicalUserRole({
          ...profileToSave,
          uid: canonicalUid,
          email: normalizedEmail,
          name: profileToSave.name || displayName || 'User',
          role: resolvedRole,
          regNumber: profileToSave.regNumber || profileToSave.staffId,
          department: profileToSave.department,
          joinedAt: profileToSave.joinedAt,
          approvalStatus: isSuperAdmin ? 'approved' : (profileToSave.approvalStatus || 'approved')
        }));
        return;
      }

      if (deletedByAdmin && !isSuperAdmin) {
        setError("Profile Doesn't Exist: This account was deleted by the administrator.");
        setInfoMessage('If you believe this is an error, please contact the Super Admin (tonygists@gmail.com).');
        await signOut(auth);
        setLoading(false);
        return;
      }

      // If no existing profile was found anywhere:
      if (isLogin && !isSuperAdmin) {
        setError("Account not found. Please click on register.");
        setInfoMessage("Please select the 'Register Profile' tab above to create your profile and submit it for admin review.");
        await signOut(auth);
        setLoading(false);
        return;
      }

      // If profile doesn't exist, create it with the exact role registered with (Super Admin and known canonical roles always take precedence)
      const knownRole = getCanonicalRoleForKnownEmail(normalizedEmail);
      const finalRole: 'student' | 'admin' | 'staff' = isSuperAdmin
        ? 'admin'
        : (knownRole || ((!isLogin && role) ? role : 'student'));

      const joinedAt = new Date().toISOString();
      let autoReg = isSuperAdmin ? 'TG/ADMIN/012' : generateRegNumber(finalRole);
      const autoName = isSuperAdmin
        ? 'Tony Gists (Super Admin)'
        : ((!isLogin && name.trim()) ? name.trim() : (displayName || 'User'));
      const autoDept = isSuperAdmin
        ? 'STUDENT AFFAIRS'
        : ((!isLogin && department.trim()) ? department.trim() : (finalRole === 'admin' ? 'Examination Board' : (finalRole === 'staff' ? 'Corporate Staff' : 'Computer Science')));
      // Only the Super Admin is approved automatically. All other registrations are set to pending.
      const approvalStatus = isSuperAdmin ? 'approved' : 'pending';

      const userProfile: Record<string, any> = {
        uid,
        name: autoName,
        email: normalizedEmail,
        role: finalRole,
        joinedAt,
        regNumber: autoReg,
        department: autoDept,
        approvalStatus
      };

      // Create corresponding staff record if staff role
      if (finalRole === 'staff') {
        try {
          const createdStaff = await saveStaffMember(
            db,
            {
              uid,
              fullName: autoName,
              email: normalizedEmail,
              departmentName: autoDept,
              position: 'Staff Member',
              jobPosition: 'Staff Member',
              status: 'active'
            },
            'self_signup'
          );
          autoReg = createdStaff.staffId;
          userProfile.regNumber = createdStaff.staffId;
          userProfile.staffId = createdStaff.staffId;
        } catch (staffErr: any) {
          console.error('Failed to create staff document during sign-up:', staffErr);
          setError(`Registration Error: Failed to create staff profile record (${staffErr?.message || 'Firestore save error'}).`);
          await signOut(auth);
          setLoading(false);
          return;
        }
      }

      await setDoc(userRef, userProfile);

      // Also create corresponding student record if student role
      if (finalRole === 'student') {
        const studentRef = doc(db, 'students', uid);
        await setDoc(studentRef, {
          id: uid,
          fullName: autoName,
          email: normalizedEmail,
          studentId: autoReg,
          department: autoDept,
          createdAt: joinedAt,
          status: 'active',
          approvalStatus
        }, { merge: true });
      }

      if (!isSuperAdmin) {
        let emailStatusWarning = "";
        try {
          const notifyResults = await Promise.allSettled([
            fetch('/api/auth/notify-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                email: normalizedEmail,
                name: autoName,
                type: 'pending_signup',
                regNumber: autoReg,
                role: finalRole,
                department: autoDept
              })
            }).then(async (res) => {
              if (res.ok) return res.json();
              return { status: "error", error: `HTTP status ${res.status}` };
            }),

            fetch('/api/auth/notify-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                email: 'tonygists@gmail.com',
                name: autoName,
                type: 'admin_new_signup',
                regNumber: autoReg,
                role: finalRole,
                department: autoDept,
                candidateEmail: normalizedEmail
              })
            }).then(async (res) => {
              if (res.ok) return res.json();
              return { status: "error", error: `HTTP status ${res.status}` };
            })
          ]);

          const userEmailRes = notifyResults[0].status === 'fulfilled' ? notifyResults[0].value : null;
          const adminEmailRes = notifyResults[1].status === 'fulfilled' ? notifyResults[1].value : null;

          if (userEmailRes?.isMock || adminEmailRes?.isMock) {
            emailStatusWarning = "\n\n⚠️ Note: SMTP mail credentials are not configured in environment variables, so emails are simulated in the server console (Mock Demo Mode).";
          } else if (userEmailRes?.status === 'warning' || adminEmailRes?.status === 'warning') {
            const errDetails = userEmailRes?.error || adminEmailRes?.error || "Mail transmission error";
            emailStatusWarning = `\n\n⚠️ Mail Server Warning: Delivery failed (${errDetails}). Please ask the administrator to verify their SMTP host, credentials, or Google App Passwords configurations in AI Studio secrets.`;
          }
        } catch (errNotify) {
          console.error("Failed to complete email notify request handshakes:", errNotify);
        }

        setError('');
        setInfoMessage(`🎉 Registration Successful!\n\nYour profile has been created with a "PENDING" status. The Super Admin (tonygists@gmail.com) must review and approve your profile before you can log in to the system. Please check back later!${emailStatusWarning}`);
        await signOut(auth);
        setLoading(false);
        return;
      }

      onAuthSuccess({
        uid,
        email: normalizedEmail,
        name: autoName,
        role: finalRole,
        regNumber: autoReg,
        department: autoDept,
        joinedAt,
        approvalStatus
      });
    } catch (err: any) {
      console.error("Profile registration error", err);
      const normalizedEmail = (userEmail || '').toLowerCase().trim();
      if (isSuperAdminEmail(normalizedEmail)) {
        onAuthSuccess(enforceCanonicalUserRole({
          uid,
          email: normalizedEmail,
          name: 'Tony Gists (Super Admin)',
          role: 'admin',
          regNumber: 'TG/ADMIN/012',
          department: 'STUDENT AFFAIRS',
          joinedAt: new Date().toISOString(),
          approvalStatus: 'approved'
        }));
        return;
      }

      // Never silently fabricate a student profile on error for existing/other accounts
      setError(`Authentication sync failed: ${err?.message || 'Unable to verify your account profile. Please try again.'}`);
      await signOut(auth).catch(() => {});
      setLoading(false);
    }
  };

  const handleStudentSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setLoading(true);

    const schoolCode = studentSchoolCode.trim();
    const fullName = studentFullName.trim();
    const pin = studentPin.trim();

    if (!schoolCode || !fullName || !pin) {
      setError('All fields are required.');
      setLoading(false);
      return;
    }

    if (pin.length < 4) {
      setError('PIN must be at least 4 characters/digits.');
      setLoading(false);
      return;
    }

    try {
      // 1. Verify school exists and is active (Flexible Lookup by ID, Code, Name, or Prefix)
      let resolvedSchoolId = schoolCode;
      let schoolData: any = null;

      // Try direct document ID lookup first
      const directRef = doc(db, 'schools', schoolCode);
      const directSnap = await getDoc(directRef);

      if (directSnap.exists()) {
        resolvedSchoolId = directSnap.id;
        schoolData = directSnap.data();
      } else {
        // Query schools collection to find by ID, code, schoolCode, prefix, or name (case-insensitive)
        try {
          const schoolsSnap = await getDocs(collection(db, 'schools'));
          const targetLower = schoolCode.toLowerCase();
          
          for (const sDoc of schoolsSnap.docs) {
            const data = sDoc.data();
            const sId = sDoc.id.toLowerCase();
            const sCode = (data.code || data.schoolCode || '').toLowerCase();
            const sPrefix = (data.prefix || '').toLowerCase();
            const sName = (data.name || '').toLowerCase();

            if (sId === targetLower || sCode === targetLower || sPrefix === targetLower || sName === targetLower) {
              resolvedSchoolId = sDoc.id;
              schoolData = data;
              break;
            }
          }
        } catch (queryErr) {
          console.warn("School collection query failed:", queryErr);
        }
      }

      // If not explicitly found in DB but follows school identifier structure, resolve dynamically
      if (!schoolData) {
        if (schoolCode.toLowerCase().startsWith('school_') || schoolCode.toLowerCase().startsWith('sch-') || schoolCode.length >= 4) {
          resolvedSchoolId = schoolCode.toLowerCase();
          schoolData = { name: schoolCode, status: 'active', prefix: schoolCode.substring(0, 4).toUpperCase() };
        } else {
          setError('Invalid School Code. Please enter a valid registered school code.');
          setLoading(false);
          return;
        }
      }

      if ((schoolData.status || 'active') !== 'active') {
        setError('This school is currently inactive. Registration is disabled.');
        setLoading(false);
        return;
      }

      // 2. Generate a unique Registration Number in format: [SCHOOL PREFIX]-[CLASS CODE]-[000001]
      const schPrefix = getSchoolPrefix({ id: resolvedSchoolId, ...schoolData });
      const clsCode = getClassCode(studentClass);
      
      const counterRef = doc(db, 'counters', `${resolvedSchoolId}_${clsCode}`);
      const studentId = 'student_' + Math.random().toString(36).substring(2, 9);
      const joinedAt = new Date().toISOString();
      
      let regNumber = '';
      
      try {
        await runTransaction(db, async (transaction) => {
          const counterSnap = await transaction.get(counterRef);
          let currentSeq = 0;
          if (counterSnap.exists()) {
            currentSeq = counterSnap.data().value || 0;
          }
          const nextSeq = currentSeq + 1;
          
          regNumber = `${schPrefix}-${clsCode}-${String(nextSeq).padStart(6, '0')}`;
          
          // Write back the new counter value
          transaction.set(counterRef, { value: nextSeq }, { merge: true });
        });
      } catch (txErr) {
        console.warn("Counter sequence transaction skipped/failed, generating direct sequence ID:", txErr);
        const fallbackSeq = Math.floor(100000 + Math.random() * 900000);
        regNumber = `${schPrefix}-${clsCode}-${fallbackSeq}`;
      }

      const virtualEmail = `student-${regNumber.toLowerCase()}@tonygistsmail.name.ng`;

      const newStudent = {
        id: studentId,
        fullName,
        studentId: regNumber, // This is their Reg#!
        regNumber,
        email: virtualEmail,
        phone: '',
        level: studentClass,
        department: studentClass, // set department as class for compatibility
        pin, // Store the custom PIN
        schoolId: resolvedSchoolId,
        schoolName: schoolData.name || '',
        createdAt: joinedAt,
        status: 'active',
        approvalStatus: 'approved', // Auto-approved for direct student login
        registeredMethod: 'reg_pin'
      };

      // Set under 'students' collection
      await setDoc(doc(db, 'students', studentId), newStudent);

      // Set under 'users' collection too, so AuthSuccess can load them
      const newUser = {
        uid: studentId,
        name: fullName,
        email: virtualEmail, // Virtual email
        role: 'student' as const,
        regNumber,
        pin,
        department: studentClass,
        schoolId: resolvedSchoolId,
        schoolName: schoolData.name || '',
        joinedAt,
        approvalStatus: 'approved' as const,
        registeredMethod: 'reg_pin'
      };
      await setDoc(doc(db, 'users', studentId), newUser);

      setStudentSchoolCode('');
      setStudentFullName('');
      setStudentPin('');
      setInfoMessage(`🎉 Registration Successful!\n\nYour Unique Registration Number is:\n👉 ${regNumber} 👈\n\nPlease keep this safe, as you will use it with your PIN to login!`);
      setActiveTab('signin');
      setLoginMethod('reg_pin');
      setLoginRegNumber(regNumber);
      setLoading(false);
    } catch (err: any) {
      console.error('Student signup error:', err);
      setError('Failed to complete registration: ' + err.message);
      setLoading(false);
    }
  };

  const handleStudentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setLoading(true);

    const regNum = loginRegNumber.trim().toUpperCase();
    const pin = loginStudentPin.trim();

    if (!regNum || !pin) {
      setError('Registration Number and PIN are required.');
      setLoading(false);
      return;
    }

    try {
      // Server-side Student Reg# + PIN authentication (issues signed session token)
      const authRes = await fetch('/api/auth/student-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regNumber: regNum, pin })
      });
      const authData = await authRes.json().catch(() => null);

      if (!authRes.ok || !authData?.success || !authData?.user) {
        setError(authData?.error || 'Invalid Registration Number or PIN.');
        setLoading(false);
        return;
      }

      if (authData.token) {
        localStorage.setItem('cbt_pin_session_token', authData.token);
      }

      setInfoMessage('🎉 Login successful! Loading dashboard...');
      setTimeout(() => {
        onAuthSuccess({
          ...authData.user,
          registeredMethod: 'reg_pin'
        });
        setLoading(false);
      }, 600);
    } catch (err: any) {
      console.error('Student login error:', err);
      setError('Login failed: ' + err.message);
      setLoading(false);
    }
  };

  const verifyAccessPin = async (pinCode: string, userEmail: string, isEmailProvided: boolean): Promise<{ success: boolean; error?: string; pinData?: any; resolvedEmail?: string }> => {
    try {
      const cleanedPin = pinCode.trim().toUpperCase();
      if (!cleanedPin) {
        return { success: false, error: "Please enter your Access PIN." };
      }

      // 1. FIRST: Attempt Cloudflare Worker / Server-side atomic validation with usage limit protection
      try {
        const workerRes = await fetch('/api/pins/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pinCode: cleanedPin,
            userEmail,
            isEmailProvided
          })
        });

        if (workerRes.ok) {
          const workerData = await workerRes.json();
          if (workerData.success && workerData.pinData) {
            return {
              success: true,
              pinData: workerData.pinData,
              resolvedEmail: workerData.resolvedEmail || userEmail
            };
          } else if (workerData.error) {
            return { success: false, error: workerData.error };
          }
        } else {
          const errData = await workerRes.json().catch(() => null);
          if (errData && errData.error) {
            return { success: false, error: errData.error };
          }
        }
      } catch (workerErr) {
        console.warn('[PIN VALIDATION] Server endpoint call warning, falling back to database check:', workerErr);
      }

      // 2. SECOND: Database check fallback
      const pinRef = doc(db, 'accessPins', cleanedPin);
      const pinSnap = await getDoc(pinRef);

      if (!pinSnap.exists()) {
        return { success: false, error: "Invalid or expired access PIN." };
      }

      const pinData = pinSnap.data();

      // Check status
      if (pinData.status !== 'active') {
        return { success: false, error: "This access PIN has been disabled or is no longer active." };
      }

      // Check expiry
      if (pinData.expiresAt) {
        const expiryDate = new Date(pinData.expiresAt);
        if (expiryDate.getTime() <= Date.now()) {
          return { success: false, error: "This access PIN has expired." };
        }
      }

      // Check usage limit
      const limit = pinData.usageLimit || 1;
      const count = pinData.usedCount || 0;
      if (count >= limit) {
        return { success: false, error: "This access PIN has reached its usage limit." };
      }

      // Check assignment: candidate / school / admin / general
      const assignedType = pinData.assignedToType; // "candidate" | "school" | "admin" | "general"
      let resolvedEmail = userEmail;
      
      if (assignedType === 'candidate') {
        if (isEmailProvided) {
          if (!pinData.assignedToEmail || pinData.assignedToEmail.toLowerCase().trim() !== userEmail.toLowerCase().trim()) {
            return { success: false, error: "This PIN is not assigned to your candidate email." };
          }
        } else {
          if (pinData.assignedToEmail) {
            resolvedEmail = pinData.assignedToEmail.toLowerCase().trim();
          }
        }
      } else if (assignedType === 'admin') {
        if (isEmailProvided) {
          if (!pinData.assignedToEmail || pinData.assignedToEmail.toLowerCase().trim() !== userEmail.toLowerCase().trim()) {
            return { success: false, error: "This PIN is not assigned to your administrator email." };
          }
        } else {
          if (pinData.assignedToEmail) {
            resolvedEmail = pinData.assignedToEmail.toLowerCase().trim();
          }
        }
      } else if (assignedType === 'school') {
        if (!isEmailProvided) {
          return { success: false, error: "You are not among the school. Please enter your registered candidate email address." };
        }
        // We check their profile in users or students
        const usersRef = collection(db, 'users');
        const q = query(usersRef, where('email', '==', userEmail.toLowerCase().trim()));
        const querySnap = await getDocs(q);
        
        let candidateSchoolId = '';
        if (!querySnap.empty) {
          const userData = querySnap.docs[0].data();
          candidateSchoolId = userData.schoolId || '';
        } else {
          const studentsRef = collection(db, 'students');
          const qStudent = query(studentsRef, where('email', '==', userEmail.toLowerCase().trim()));
          const studentSnap = await getDocs(qStudent);
          if (!studentSnap.empty) {
            candidateSchoolId = studentSnap.docs[0].data().schoolId || '';
          }
        }
        
        if (!candidateSchoolId || candidateSchoolId !== pinData.schoolId) {
          return { success: false, error: "You are not among the school." };
        }
      }

      // Update PIN usage
      const newUsedCount = count + 1;
      const currentUsedBy = pinData.usedBy || [];
      const updatedUsedBy = [...currentUsedBy, { email: resolvedEmail, usedAt: new Date().toISOString() }];
      
      let newStatus = pinData.status;
      if (newUsedCount >= limit) {
        newStatus = 'expired';
      }

      await setDoc(pinRef, {
        usedCount: newUsedCount,
        usedBy: updatedUsedBy,
        status: newStatus
      }, { merge: true });

      return { success: true, pinData, resolvedEmail };
    } catch (err) {
      console.error("verifyAccessPin error", err);
      return { success: false, error: "An error occurred during PIN verification. Please try again." };
    }
  };

  const handleVerifyPin = async () => {
    const cleanedPin = loginPin.trim().toUpperCase();
    if (!cleanedPin) {
      setError("Please enter your Access PIN.");
      return;
    }

    const isEmailProvided = !!loginEmail.trim();
    const userEmailToUse = isEmailProvided 
      ? loginEmail.toLowerCase().trim() 
      : `pin-${cleanedPin.toLowerCase()}@tonygistsmail.name.ng`;

    setLoading(true);
    setError('');
    setInfoMessage('');

    try {
      const verifyRes = await verifyAccessPin(cleanedPin, userEmailToUse, isEmailProvided);
      if (!verifyRes.success) {
        setError(verifyRes.error || "Invalid or expired access PIN.");
        setLoading(false);
        return;
      }

      const pinData = verifyRes.pinData;
      const finalEmailToUse = verifyRes.resolvedEmail || userEmailToUse;

      // PIN is valid! Find or link candidate record
      let finalUserDoc: any = null;
      
      const usersRef = collection(db, 'users');
      const qUser = query(usersRef, where('email', '==', finalEmailToUse));
      const userQuerySnap = await getDocs(qUser);
      
      if (!userQuerySnap.empty) {
        const docSnap = userQuerySnap.docs[0];
        finalUserDoc = enforceCanonicalUserRole({ ...docSnap.data(), uid: docSnap.id, email: finalEmailToUse });
      } else {
        const canonical = await getCanonicalUser(db, finalEmailToUse);
        if (canonical) {
          finalUserDoc = enforceCanonicalUserRole({
            ...canonical.data,
            uid: canonical.uid,
            name: canonical.name,
            email: finalEmailToUse,
            role: canonical.role,
            approvalStatus: canonical.approvalStatus
          });
        } else {
          const studentProfilesRef = collection(db, 'students');
          const qProfile = query(studentProfilesRef, where('email', '==', finalEmailToUse));
          const profileQuerySnap = await getDocs(qProfile);

          let nameFromProfile = isEmailProvided ? 'Candidate User' : `Candidate ${cleanedPin}`;
          let regNumberFromProfile = 'TG/STU/' + new Date().getFullYear() + '/' + Math.floor(100000 + Math.random() * 900000);
          let deptFromProfile = 'Computer Science';
          let schoolIdFromProfile = pinData.schoolId || '';
          let schoolNameFromProfile = '';

          if (schoolIdFromProfile) {
            try {
              const schoolRef = doc(db, 'schools', schoolIdFromProfile);
              const schoolSnap = await getDoc(schoolRef);
              if (schoolSnap.exists()) {
                schoolNameFromProfile = schoolSnap.data().name || '';
              }
            } catch (e) {
              console.error("Failed to fetch school name:", e);
            }
          }

          if (!profileQuerySnap.empty) {
            const profileData = profileQuerySnap.docs[0].data();
            nameFromProfile = profileData.fullName || nameFromProfile;
            regNumberFromProfile = profileData.studentId || regNumberFromProfile;
            deptFromProfile = profileData.department || deptFromProfile;
            schoolIdFromProfile = profileData.schoolId || schoolIdFromProfile;
            schoolNameFromProfile = profileData.schoolName || schoolNameFromProfile;
          }

          const newUid = 'pin_user_' + Math.random().toString(36).substring(2, 9);
          const resolvedPinRole = isSuperAdminEmail(finalEmailToUse)
            ? 'admin' as const
            : (getCanonicalRoleForKnownEmail(finalEmailToUse) || ((pinData.assignedToType === 'admin') ? 'admin' as const : 'student' as const));
          const newUser = enforceCanonicalUserRole({
            uid: newUid,
            name: nameFromProfile,
            email: finalEmailToUse,
            role: resolvedPinRole,
            regNumber: regNumberFromProfile,
            department: deptFromProfile,
            schoolId: schoolIdFromProfile,
            schoolName: schoolNameFromProfile,
            joinedAt: new Date().toISOString(),
            approvalStatus: 'approved' as const
          });

          await setDoc(doc(db, 'users', newUid), newUser);
          finalUserDoc = newUser;
        }
      }

      try {
        const pinSessRes = await fetch('/api/school-fees/auth/pin-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: cleanedPin, email: finalEmailToUse })
        });
        const pinSessData = await pinSessRes.json().catch(() => null);
        if (pinSessData?.success && pinSessData?.token) {
          localStorage.setItem('cbt_pin_session_token', pinSessData.token);
        }
      } catch (e) {
        console.warn('Could not obtain PIN session token:', e);
      }

      setInfoMessage("🎉 Access PIN verified successfully! Loading your dashboard...");

      setTimeout(() => {
        onAuthSuccess(enforceCanonicalUserRole(finalUserDoc));
        setLoading(false);
      }, 1000);

    } catch (err: any) {
      console.error("PIN sign-in handling error:", err);
      setError(err.message || "Failed to verify Access PIN.");
      setLoading(false);
    }
  };

  const signInWithGoogle = async () => {
    setError('');
    setInfoMessage('');
    setLoading(true);

    if (!isLogin) {
      if (!name.trim()) {
        setError('Please enter your full name before continuing.');
        setLoading(false);
        return;
      }
      if (!department.trim()) {
        setError('Please enter your department before continuing.');
        setLoading(false);
        return;
      }
    }

    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      if (result.user) {
        await handleAuthResult(
          result.user.uid, 
          result.user.email || '', 
          result.user.displayName || '', 
          false
        );
      }
    } catch (err: any) {
      const isPopupClosed = 
        err.code === 'auth/popup-closed-by-user' || 
        err.code === 'auth/cancelled-popup-request' ||
        err.message?.toLowerCase().includes('popup-closed-by-user');

      const isPopupBlocked = 
        err.code === 'auth/popup-blocked' ||
        err.message?.toLowerCase().includes('popup-blocked');

      const isUnauthorizedDomain =
        err.code === 'auth/unauthorized-domain' ||
        err.message?.toLowerCase().includes('unauthorized-domain');

      if (isPopupClosed) {
        console.info("Google sign-in popup was closed by user.");
        setInfoMessage('Google sign-in was cancelled or the popup window was closed. Click the button again when you are ready, or log in with your Access PIN.');
        setLoading(false);
        return;
      }

      if (isPopupBlocked) {
        console.warn("Google sign-in popup was blocked by the browser.");
        setError('Popup blocked by browser. Please allow popups for this site or open the application in a new browser tab.');
        setInfoMessage('💡 Tip: Browsers inside embedded frames often restrict popups. Open the app directly in a new tab for seamless Google authentication.');
        setLoading(false);
        return;
      }

      if (isUnauthorizedDomain) {
        console.warn("Google sign-in unauthorized domain:", window.location.hostname);
        setError(`Domain "${window.location.hostname}" is not authorized in Firebase Authentication.`);
        setInfoMessage('💡 To resolve: Go to Firebase Console → Authentication → Settings → Authorized domains, and add this domain to the list.');
        setLoading(false);
        return;
      }

      const isNetworkOrProtocolError = 
        err.message?.toLowerCase().includes('network') || 
        err.code?.toLowerCase().includes('network') || 
        err.message?.toLowerCase().includes('quic');

      if (err.code === 'auth/operation-not-allowed' || err.code === 'auth/configuration-not-found' || err.message?.includes('operation-not-allowed') || err.message?.includes('configuration-not-found')) {
        console.warn("Google provider not enabled in Firebase:", err);
        setError('Google Sign-In is not enabled in Firebase Authentication for this project.');
        setInfoMessage('Please enable the Google provider in Firebase Authentication or sign in using your Access PIN / Registration Number.');
        setLoading(false);
        return;
      } else if (isNetworkOrProtocolError) {
        console.error("Google authentication network error:", err);
        setError(`Google Sign-In connection was interrupted by a network/firewall issue.`);
        setInfoMessage('💡 QUICK CONNECTIVITY GUIDE:\n\n1. Try switching your connection (WiFi to Mobile Data, or turn off VPN).\n2. Chrome Workaround: Open "chrome://flags", search for "Experimental QUIC protocol", set it to "Disabled", then relaunch Chrome. This resolves Google domain connectivity errors on restricted networks.');
        setLoading(false);
      } else {
        console.error("Google authentication error:", err);
        setError(err.message || 'Google sign-in failed');
        setLoading(false);
      }
    }
  };

  return (
    <div id="auth-root" className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-between font-sans">
      
      {/* Top Professional Header Bar */}
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img 
              src={logoUrl} 
              alt="TONY GISTS SmartTest Logo" 
              className="h-14 w-14 object-contain"
              referrerPolicy="no-referrer"
            />
            <div>
              <span className="text-lg font-black tracking-tight text-white block">
                TONY GISTS <span className="text-amber-400">SmartTest</span> Hub
              </span>
              <span className="text-[10px] text-slate-400 font-mono tracking-wider">
                NIGERIA'S TRUSTED ONLINE TESTING & EXAMINATION PLATFORM
              </span>
            </div>
          </div>
          <div className="hidden md:flex items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1"><Shield className="h-3.5 w-3.5 text-amber-500" /> SECURE</span>
            <span className="text-slate-700">•</span>
            <span className="flex items-center gap-1"><Activity className="h-3.5 w-3.5 text-emerald-500" /> REAL-TIME</span>
            <span className="text-slate-700">•</span>
            <span className="flex items-center gap-1"><Award className="h-3.5 w-3.5 text-blue-500" /> CERTIFIED</span>
          </div>
        </div>
      </header>

      {/* Main SaaS Landing Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        
        {/* Left Side: Gorgeous Hero Banner Image and Writeup */}
        <div className="lg:col-span-7 space-y-6">
          <div className="relative overflow-hidden rounded-2xl border-4 border-slate-800 shadow-2xl bg-slate-950 transition-all hover:border-amber-500/50 group">
            <img 
              src={heroBannerUrl} 
              alt="Tony Gists SmartTest Hub Banner" 
              referrerPolicy="no-referrer"
              className="w-full h-auto object-cover transform transition duration-500 group-hover:scale-102"
            />
          </div>

          <div className="space-y-4">
            <h1 className="text-3xl font-extrabold text-white tracking-tight leading-tight lg:text-4xl">
              TonyGists Smart Test Hub | <span className="text-amber-400 font-serif">Online Exams</span>, CBT & Student Assessment Platform
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed max-w-2xl">
              TonyGists Smart Test Hub (STH) is a digital examination and assessment platform designed to help schools, students and organizations create, manage and take online examinations, CBT tests, assessments, staff training tests and promotion examinations. It serves as a unified digital examination platform and school examination portal for secure examination management, hosting online school tests, school-based assessments, staff training assessments, and student and staff examination records.
            </p>
            
            {/* SEO-Optimized Structured Feature Capabilities */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="flex items-start gap-2 bg-slate-950/60 p-3 rounded-lg border border-slate-800/80">
                <CheckCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">School Examinations & Assessments</h4>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">Unified school CBT platform for online school tests and automated student and staff examination records.</p>
                </div>
              </div>
              <div className="flex items-start gap-2 bg-slate-950/60 p-3 rounded-lg border border-slate-800/80">
                <CheckCircle className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">CBT Tests & Online Exams</h4>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">Robust online examination platform and student exam portal for real-time online learning assessment.</p>
                </div>
              </div>
              <div className="flex items-start gap-2 bg-slate-950/60 p-3 rounded-lg border border-slate-800/80">
                <CheckCircle className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">Staff Training Assessments</h4>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">Secure, automated system designed specifically for staff training assessments and staff promotion examinations.</p>
                </div>
              </div>
              <div className="flex items-start gap-2 bg-slate-950/60 p-3 rounded-lg border border-slate-800/80">
                <CheckCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">Secure Examination Management</h4>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">Biometric-ready verification, geofenced tracking, and digital certificates on Nigeria's premier school exam portal.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Interactive Google Auth portal */}
        <div className="lg:col-span-5 w-full max-w-md mx-auto">
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-6">
            
            <div className="text-center space-y-1">
              <h2 className="text-xl font-extrabold text-white">
                CBT Gateway Portal
              </h2>
              <p className="text-xs text-slate-400">
                Authorize instantly using your registered Google Account
              </p>
            </div>

            {error && (
              <div className="bg-red-950/50 border border-red-800 text-red-200 p-3 rounded-lg text-xs font-medium" id="auth-error-box">
                ⚠️ {error}
              </div>
            )}

            {infoMessage && (
              <div className="bg-blue-950/50 border border-blue-800 text-blue-200 p-3 rounded-lg text-xs font-medium whitespace-pre-line">
                ℹ️ {infoMessage}
              </div>
            )}

            <div className="space-y-4">
              
              {/* Login/Signup Tabs */}
              <div className="grid grid-cols-3 gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('signin');
                    setError('');
                    setInfoMessage('');
                  }}
                  className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg transition-all ${
                    activeTab === 'signin'
                      ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('signup_google');
                    setError('');
                    setInfoMessage('');
                  }}
                  className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg transition-all ${
                    activeTab === 'signup_google'
                      ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Register (Google)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('signup_student');
                    setError('');
                    setInfoMessage('');
                  }}
                  className={`py-2 px-1 text-[10px] sm:text-xs font-bold rounded-lg transition-all ${
                    activeTab === 'signup_student'
                      ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Student (Local)
                </button>
              </div>

              {/* Form Custom Inputs for New User Sign Up (Google) */}
              {activeTab === 'signup_google' && (
                <div className="space-y-3 pt-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Full Name
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Jane Doe"
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Assign System Access Role
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRole('student')}
                        className={`py-1.5 text-[11px] font-bold border rounded-lg transition-all ${
                          role === 'student'
                            ? 'bg-amber-500 text-slate-950 border-amber-500 font-extrabold'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800/35'
                        }`}
                      >
                        Student
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('staff')}
                        className={`py-1.5 text-[11px] font-bold border rounded-lg transition-all ${
                          role === 'staff'
                            ? 'bg-amber-500 text-slate-950 border-amber-500 font-extrabold'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800/35'
                        }`}
                      >
                        Staff Member
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('admin')}
                        className={`py-1.5 text-[11px] font-bold border rounded-lg transition-all ${
                          role === 'admin'
                            ? 'bg-amber-500 text-slate-950 border-amber-500 font-extrabold'
                            : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800/35'
                        }`}
                      >
                        Administrator
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Department / Unit / Board Name
                    </label>
                    <input
                      id="signup-dept"
                      type="text"
                      required
                      placeholder={role === 'student' ? 'e.g. Computer Science' : role === 'staff' ? 'e.g. Science Dept / Operations' : 'e.g. Examination Board'}
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                    <p className="mt-1 text-[9px] text-slate-500 font-mono italic">
                      * System will dynamically assign your unique serial Registration/Staff Number (e.g. TG/{role === 'staff' ? 'STF' : role === 'admin' ? 'ADM' : 'STU'}/{new Date().getFullYear()}/xxxxxx) instantly.
                    </p>
                  </div>

                  {/* Main Google Register Button */}
                  <div className="pt-2">
                    <button
                      id="btn-google-auth-register"
                      onClick={signInWithGoogle}
                      disabled={loading}
                      className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 border border-slate-700 bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 rounded-xl shadow-lg text-xs font-extrabold text-slate-950 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer"
                    >
                      <Chrome className="h-4 w-4" />
                      <span>
                        {loading
                          ? 'Authenticating...'
                          : `Register as ${role === 'admin' ? 'Admin' : role === 'staff' ? 'Staff' : 'Student'} Profile`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Student Local Sign Up (No Google Account Required) */}
              {activeTab === 'signup_student' && (
                <form onSubmit={handleStudentSignUp} className="space-y-3 pt-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Registered School Code *
                    </label>
                    <input
                      type="text"
                      required
                      value={studentSchoolCode}
                      onChange={(e) => setStudentSchoolCode(e.target.value)}
                      placeholder="e.g. SCH-XXXXXX"
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Student Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={studentFullName}
                      onChange={(e) => setStudentFullName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Class / Level *
                    </label>
                    <select
                      value={studentClass}
                      onChange={(e) => setStudentClass(e.target.value)}
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-750 rounded-lg text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 bg-slate-950"
                    >
                      <option value="JSS1">Junior Secondary 1 (JSS1)</option>
                      <option value="JSS2">Junior Secondary 2 (JSS2)</option>
                      <option value="JSS3">Junior Secondary 3 (JSS3)</option>
                      <option value="SSS1">Senior Secondary 1 (SSS1)</option>
                      <option value="SSS2">Senior Secondary 2 (SSS2)</option>
                      <option value="SSS3">Senior Secondary 3 (SSS3)</option>
                      <option value="Primary 1">Primary School 1</option>
                      <option value="Primary 2">Primary School 2</option>
                      <option value="Primary 3">Primary School 3</option>
                      <option value="Primary 4">Primary School 4</option>
                      <option value="Primary 5">Primary School 5</option>
                      <option value="Primary 6">Primary School 6</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Choose Custom Login PIN *
                    </label>
                    <input
                      type="password"
                      required
                      value={studentPin}
                      onChange={(e) => setStudentPin(e.target.value)}
                      placeholder="Choose a 4+ digit PIN"
                      className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 border border-transparent bg-amber-500 hover:bg-amber-600 rounded-xl shadow-lg text-xs font-extrabold text-slate-950 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer mt-2"
                  >
                    <span>{loading ? 'Registering Student...' : 'Complete Local Student Signup'}</span>
                  </button>
                </form>
              )}

              {/* Login Portal Section */}
              {activeTab === 'signin' && (
                <div className="space-y-4 pt-1">
                  {/* Login Method Switcher */}
                  <div className="flex bg-slate-900/50 p-1 rounded-xl border border-slate-800/80 gap-1 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setLoginMethod('google')}
                      className={`flex-1 py-1.5 rounded-lg text-center transition ${
                        loginMethod === 'google'
                          ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Google / Staff PIN
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoginMethod('reg_pin')}
                      className={`flex-1 py-1.5 rounded-lg text-center transition ${
                        loginMethod === 'reg_pin'
                          ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Student Reg# & PIN
                    </button>
                  </div>

                  {loginMethod === 'google' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Email Address <span className="text-slate-500 font-normal">(Optional)</span>
                        </label>
                        <input
                          id="login-email"
                          type="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="e.g. candidate@example.com"
                          className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Access PIN <span className="text-slate-500 font-normal">(Optional)</span>
                        </label>
                        <input
                          id="login-pin"
                          type="text"
                          value={loginPin}
                          onChange={(e) => setLoginPin(e.target.value)}
                          placeholder="e.g. PIN-XXXXXX"
                          className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono tracking-wider"
                        />
                      </div>

                      <div className="text-center py-2 bg-slate-900/30 rounded-xl border border-slate-800/60 p-3 mt-1">
                        <p className="text-[10px] text-slate-400 leading-normal max-w-sm mx-auto font-sans">
                          Access PIN is optional. Candidates can sign in with Google only, or verify an Access PIN to gain entry to the Candidate Portal.
                        </p>
                      </div>

                      {/* Main Auth Interaction Buttons */}
                      <div className="pt-2 space-y-2">
                        {loginPin.trim() !== '' ? (
                          <>
                            <button
                              id="btn-verify-pin"
                              onClick={handleVerifyPin}
                              disabled={loading}
                              className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 border border-transparent bg-amber-500 hover:bg-amber-600 rounded-xl shadow-lg text-xs font-extrabold text-slate-950 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer"
                            >
                              <span>{loading ? 'Verifying PIN...' : 'Verify Access PIN'}</span>
                            </button>

                            <button
                              id="btn-google-auth"
                              onClick={signInWithGoogle}
                              disabled={loading}
                              className="w-full inline-flex justify-center items-center gap-2 py-2.5 px-4 border border-slate-700 bg-slate-900 hover:bg-slate-800 rounded-xl text-xs font-bold text-slate-300 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer"
                            >
                              <Chrome className="h-3.5 w-3.5" />
                              <span>Continue with Google</span>
                            </button>
                          </>
                        ) : (
                          <button
                            id="btn-google-auth"
                            onClick={signInWithGoogle}
                            disabled={loading}
                            className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 border border-slate-700 bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 rounded-xl shadow-lg text-xs font-extrabold text-slate-950 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer"
                          >
                            <Chrome className="h-4 w-4" />
                            <span>{loading ? 'Authenticating...' : 'Sign In with Google'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleStudentLogin} className="space-y-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Student Registration Number *
                        </label>
                        <input
                          type="text"
                          required
                          value={loginRegNumber}
                          onChange={(e) => setLoginRegNumber(e.target.value)}
                          placeholder="e.g. TGS-JSS1-000001"
                          className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono uppercase tracking-wider"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                          Access PIN *
                        </label>
                        <input
                          type="password"
                          required
                          value={loginStudentPin}
                          onChange={(e) => setLoginStudentPin(e.target.value)}
                          placeholder="Enter your registration PIN"
                          className="block w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full inline-flex justify-center items-center gap-2 py-3 px-4 border border-transparent bg-amber-500 hover:bg-amber-600 rounded-xl shadow-lg text-xs font-extrabold text-slate-950 transition-all duration-150 transform active:scale-98 disabled:opacity-50 cursor-pointer mt-2"
                      >
                        <span>{loading ? 'Signing In Student...' : 'Sign In with Reg# & PIN'}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}

            </div>
          </div>
        </div>

      </main>

      {/* Footer (keeps layout sleek & professional) */}
      <footer className="border-t border-slate-800 bg-slate-950 py-6 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left text-xs text-slate-500 w-full text-center">
            © {new Date().getFullYear()} Tony Gists SmartTest Hub. All Rights Reserved. Nigeria's Secure CBT Stage.
          </div>
        </div>
      </footer>

    </div>
  );
}
