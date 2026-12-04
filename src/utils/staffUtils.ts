import { 
  Firestore, 
  doc, 
  getDoc, 
  setDoc, 
  collection, 
  query, 
  where, 
  getDocs,
  deleteDoc
} from 'firebase/firestore';
import { StaffMember, CBTUser, isSuperAdminEmail, getCanonicalRoleForKnownEmail } from '../types';
import { uploadToR2 } from '../services/r2-client';

/**
 * Generate a sequential Staff ID in format: TG/STF/YYYY/000001
 */
export async function generateSequentialStaffId(db: any): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `TG/STF/${currentYear}/`;

  try {
    const staffRef = collection(db, 'staff');
    const snapshot = await getDocs(staffRef);

    let maxNum = 0;
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const stId: string = data.staffId || data.regNumber || '';
      if (stId) {
        // Match numbers in Staff ID strings like TG/STF/2026/000005 or STF-001 or STF-2026-0001
        const digitsMatch = stId.match(/(\d+)(?!.*\d)/);
        if (digitsMatch) {
          const num = parseInt(digitsMatch[1], 10);
          if (!isNaN(num) && num > maxNum) {
            maxNum = num;
          }
        }
      }
    });

    const nextNum = maxNum + 1;
    const formattedNum = String(nextNum).padStart(6, '0');
    return `${prefix}${formattedNum}`;
  } catch (err) {
    console.warn('Error generating sequential staff ID, using timestamp fallback:', err);
    const fallbackNum = String(Math.floor(100000 + Math.random() * 900000));
    return `${prefix}${fallbackNum}`;
  }
}

/**
 * Search for an existing staff document by UID or email to avoid duplicates
 */
export async function findExistingStaffRecord(db: any, uid?: string, email?: string) {
  if (uid) {
    const docRef = doc(db, 'staff', uid);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { id: snap.id, ref: docRef, data: snap.data() as StaffMember };
    }
  }

  if (email) {
    const normalizedEmail = email.toLowerCase().trim();
    const q = query(collection(db, 'staff'), where('email', '==', normalizedEmail));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const docSnap = snap.docs[0];
      return { id: docSnap.id, ref: docSnap.ref, data: docSnap.data() as StaffMember };
    }
  }

  return null;
}

export interface SaveStaffParams {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  departmentId?: string;
  departmentName?: string;
  position?: string;
  jobPosition?: string;
  staffId?: string;
  status?: string;
  employmentStatus?: 'Active' | 'Inactive' | 'On Leave' | 'Terminated';
  orgId?: string;
  orgName?: string;
  schoolId?: string;
  schoolName?: string;
  rank?: string;
  gradeLevel?: string;
  employmentDate?: string;
  passportPhoto?: string;
  signature?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  address?: string;
  bloodGroup?: string;
  assignedClasses?: string[];
  assignedSubjects?: string[];
  approvalStatus?: string;
}

/**
 * Create or Update a Staff Member Record in staff/{uid} and users/{uid}
 */
export async function saveStaffMember(
  db: any,
  params: SaveStaffParams,
  createdBy: 'self_signup' | 'admin'
): Promise<StaffMember> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const targetUid = params.uid;

  // 1. Check if record already exists by UID or Email
  const existingRecord = await findExistingStaffRecord(db, targetUid, normalizedEmail);

  let finalStaffId = params.staffId?.trim();
  let createdAt = new Date().toISOString();

  if (existingRecord) {
    if (!finalStaffId && existingRecord.data.staffId) {
      finalStaffId = existingRecord.data.staffId;
    }
    if (existingRecord.data.createdAt) {
      createdAt = existingRecord.data.createdAt;
    }
  }

  if (!finalStaffId) {
    finalStaffId = await generateSequentialStaffId(db);
  }

  const deptName = params.departmentName || params.departmentId || 'General Staff';
  const posTitle = params.position || params.jobPosition || 'Staff Member';
  const currentStatus = params.status || params.employmentStatus || 'active';
  const finalApprovalStatus = params.approvalStatus || (createdBy === 'self_signup' ? 'pending' : 'approved');

  // 2. Build canonical staff payload
  const staffPayload: Record<string, any> = {
    id: targetUid,
    uid: targetUid,
    staffId: finalStaffId,
    fullName: params.fullName.trim(),
    email: normalizedEmail,
    phone: params.phone?.trim() || (existingRecord?.data.phone || ''),
    departmentId: params.departmentId || (existingRecord?.data.departmentId || 'dept_general'),
    departmentName: deptName,
    position: posTitle,
    jobPosition: posTitle,
    role: 'staff',
    status: currentStatus.toLowerCase() === 'active' ? 'active' : currentStatus,
    employmentStatus: currentStatus.toLowerCase() === 'active' ? 'Active' : currentStatus,
    createdBy: existingRecord?.data?.createdBy || createdBy,
    createdAt: createdAt,
    updatedAt: new Date().toISOString(),
    orgId: params.orgId || params.schoolId || (existingRecord?.data.orgId || 'default_org'),
    orgName: params.orgName || params.schoolName || (existingRecord?.data.orgName || 'Organization'),
    schoolId: params.schoolId || params.orgId || (existingRecord?.data.schoolId || 'default_org'),
    schoolName: params.schoolName || params.orgName || (existingRecord?.data.schoolName || 'Organization'),
    rank: params.rank || (existingRecord?.data.rank || 'Junior'),
    gradeLevel: params.gradeLevel || (existingRecord?.data.gradeLevel || 'Level 1'),
    employmentDate: params.employmentDate || (existingRecord?.data.employmentDate || new Date().toISOString().split('T')[0]),
    approvalStatus: finalApprovalStatus
  };

  const entityKey = targetUid || finalStaffId || 'staff_' + Date.now();
  let finalPassportPhoto = params.passportPhoto || existingRecord?.data.passportPhoto;
  let passportPhotoMeta: any = existingRecord?.data.passportPhotoMetadata;
  let finalSignature = params.signature || existingRecord?.data.signature;
  let signatureMeta: any = existingRecord?.data.signatureMetadata;

  if (params.passportPhoto && params.passportPhoto.startsWith('data:')) {
    const r2Res = await uploadToR2({
      base64Data: params.passportPhoto,
      fileName: 'passport_photo.jpg',
      category: 'staff',
      entityId: entityKey,
      subfolder: 'profile',
      replaceObjectKey: existingRecord?.data.passportPhotoMetadata?.objectKey || existingRecord?.data.passportPhoto
    });
    finalPassportPhoto = r2Res.downloadUrl;
    passportPhotoMeta = {
      storageProvider: r2Res.storageProvider,
      bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
      objectKey: r2Res.objectKey,
      fileName: r2Res.fileName,
      contentType: r2Res.contentType,
      size: r2Res.size,
      uploadedAt: r2Res.uploadedAt,
      downloadUrl: r2Res.downloadUrl
    };
  }

  if (params.signature && params.signature.startsWith('data:')) {
    const r2Res = await uploadToR2({
      base64Data: params.signature,
      fileName: 'signature.png',
      category: 'staff',
      entityId: entityKey,
      subfolder: 'signature',
      replaceObjectKey: existingRecord?.data.signatureMetadata?.objectKey || existingRecord?.data.signature
    });
    finalSignature = r2Res.downloadUrl;
    signatureMeta = {
      storageProvider: r2Res.storageProvider,
      bucketName: r2Res.bucketName || 'tonygists-smart-test-hubtonygists2gmail',
      objectKey: r2Res.objectKey,
      fileName: r2Res.fileName,
      contentType: r2Res.contentType,
      size: r2Res.size,
      uploadedAt: r2Res.uploadedAt,
      downloadUrl: r2Res.downloadUrl
    };
  }

  if (finalPassportPhoto) {
    staffPayload.passportPhoto = finalPassportPhoto;
    if (passportPhotoMeta) staffPayload.passportPhotoMetadata = passportPhotoMeta;
  }
  if (finalSignature) {
    staffPayload.signature = finalSignature;
    if (signatureMeta) staffPayload.signatureMetadata = signatureMeta;
  }
  staffPayload.lastIdCardEditAt = new Date().toISOString();
  staffPayload.idCardEditExpiresAt = existingRecord?.data.idCardEditExpiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  staffPayload.idCardEditLocked = false;
  if (params.emergencyContactName || existingRecord?.data.emergencyContactName) {
    staffPayload.emergencyContactName = params.emergencyContactName || existingRecord?.data.emergencyContactName;
  }
  if (params.emergencyContactPhone || existingRecord?.data.emergencyContactPhone) {
    staffPayload.emergencyContactPhone = params.emergencyContactPhone || existingRecord?.data.emergencyContactPhone;
  }
  if (params.address || existingRecord?.data.address) {
    staffPayload.address = params.address || existingRecord?.data.address;
  }
  if (params.bloodGroup || existingRecord?.data.bloodGroup) {
    staffPayload.bloodGroup = params.bloodGroup || existingRecord?.data.bloodGroup;
  }
  if (params.assignedClasses || existingRecord?.data.assignedClasses) {
    staffPayload.assignedClasses = params.assignedClasses || existingRecord?.data.assignedClasses || [];
  }
  if (params.assignedSubjects || existingRecord?.data.assignedSubjects) {
    staffPayload.assignedSubjects = params.assignedSubjects || existingRecord?.data.assignedSubjects || [];
  }

  // Preserve existing record ID if found so foreign keys stay intact, linking new UID as firebaseUid
  const canonicalDocId = existingRecord ? existingRecord.id : targetUid;
  if (existingRecord && existingRecord.id !== targetUid) {
    staffPayload.id = canonicalDocId;
    staffPayload.firebaseUid = targetUid;
  }

  // 3. Save to central staff/{canonicalDocId}
  const staffRef = doc(db, 'staff', canonicalDocId);
  await setDoc(staffRef, staffPayload, { merge: true });

  // 4. Save to central users/{uid} for Auth compatibility
  const userRef = doc(db, 'users', targetUid);
  await setDoc(userRef, {
    uid: targetUid,
    name: params.fullName.trim(),
    email: normalizedEmail,
    role: 'staff',
    staffId: finalStaffId,
    regNumber: finalStaffId,
    phone: params.phone?.trim() || '',
    department: deptName,
    departmentId: params.departmentId || 'dept_general',
    jobPosition: posTitle,
    approvalStatus: finalApprovalStatus,
    joinedAt: createdAt,
    orgId: staffPayload.orgId,
    orgName: staffPayload.orgName,
    schoolId: staffPayload.schoolId,
    schoolName: staffPayload.schoolName
  }, { merge: true });

  return staffPayload as StaffMember;
}

/**
 * Sync staff profile on login if document is missing from staff/{uid}
 */
export async function syncStaffProfileOnLogin(
  db: any,
  user: { uid: string; email: string; displayName?: string | null },
  cbtUser?: CBTUser | null
): Promise<void> {
  try {
    const targetUid = user.uid;
    const email = user.email.toLowerCase().trim();

    // Check staff/{uid}
    const staffDocRef = doc(db, 'staff', targetUid);
    const snap = await getDoc(staffDocRef);

    if (!snap.exists()) {
      // Search if a staff doc exists under another ID matching this email
      const existing = await findExistingStaffRecord(db, undefined, email);

      if (existing) {
        // Link and write to staff/{uid}
        await saveStaffMember(db, {
          uid: targetUid,
          fullName: existing.data.fullName || user.displayName || email.split('@')[0],
          email: email,
          phone: existing.data.phone,
          departmentId: existing.data.departmentId,
          departmentName: existing.data.departmentName,
          position: existing.data.position || existing.data.jobPosition,
          jobPosition: existing.data.jobPosition || existing.data.position,
          staffId: existing.data.staffId,
          status: existing.data.status || 'active',
          orgId: existing.data.orgId,
          orgName: existing.data.orgName
        }, existing.data.createdBy as any || 'self_signup');
      } else {
        // Create new missing staff profile
        await saveStaffMember(db, {
          uid: targetUid,
          fullName: cbtUser?.name || user.displayName || email.split('@')[0],
          email: email,
          phone: cbtUser?.phone || '',
          departmentId: cbtUser?.departmentId || 'dept_general',
          departmentName: cbtUser?.department || 'General Staff',
          position: cbtUser?.jobPosition || 'Staff Member',
          jobPosition: cbtUser?.jobPosition || 'Staff Member',
          staffId: cbtUser?.staffId || cbtUser?.regNumber,
          status: 'active'
        }, 'self_signup');
      }
    }
  } catch (err) {
    console.error('Error synchronizing staff profile on login:', err);
  }
}

/**
 * Retrieves the canonical user record using normalized email address.
 * Standardizes approvalStatus to one consistent field.
 */
export async function getCanonicalUser(
  db: any,
  email: string
): Promise<{
  uid: string;
  role: 'student' | 'admin' | 'staff';
  approvalStatus: 'approved' | 'pending' | 'rejected' | 'terminated';
  name: string;
  data: any;
} | null> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  // 1. Check existing record in users collection first (authoritative/canonical source used by Admin)
  const qUsers = query(collection(db, 'users'), where('email', '==', normalizedEmail));
  const usersSnap = await getDocs(qUsers);
  if (!usersSnap.empty) {
    // If multiple user docs exist for the same email, prefer the one matching the canonical role
    const knownRole = getCanonicalRoleForKnownEmail(normalizedEmail);
    const preferredDocSnap =
      (knownRole
        ? usersSnap.docs.find((d) => String(d.data()?.role || '').toLowerCase() === knownRole)
        : null) || usersSnap.docs[0];
    const data = preferredDocSnap.data();

    // Map any alternative status field to approvalStatus consistently
    const rawStatus = data.approvalStatus || data.approval_status || data.status || 'approved';
    let approvalStatus: 'approved' | 'pending' | 'rejected' | 'terminated' = 'approved';
    const cleanStatus = String(rawStatus).toLowerCase();

    if (isSuperAdminEmail(normalizedEmail)) {
      approvalStatus = 'approved';
    } else if (cleanStatus === 'pending') {
      approvalStatus = 'pending';
    } else if (cleanStatus === 'declined' || cleanStatus === 'rejected') {
      approvalStatus = 'rejected';
    } else if (cleanStatus === 'terminated') {
      approvalStatus = 'terminated';
    }

    const resolvedRole: 'student' | 'admin' | 'staff' = isSuperAdminEmail(normalizedEmail)
      ? 'admin'
      : (knownRole || ((data.role || 'student') as 'student' | 'admin' | 'staff'));

    return {
      uid: preferredDocSnap.id,
      role: resolvedRole,
      approvalStatus,
      name: isSuperAdminEmail(normalizedEmail)
        ? (data.name && data.name !== 'Tony Gists' ? data.name : 'Tony Gists (Super Admin)')
        : (data.name || data.fullName || normalizedEmail.split('@')[0]),
      data: {
        ...data,
        uid: preferredDocSnap.id,
        role: resolvedRole,
        approvalStatus,
        ...(isSuperAdminEmail(normalizedEmail)
          ? {
              regNumber:
                data.regNumber && !String(data.regNumber).toUpperCase().startsWith('TG/STU/')
                  ? data.regNumber
                  : 'TG/ADMIN/012',
              department:
                data.department && data.department !== 'Computer Science'
                  ? data.department
                  : 'STUDENT AFFAIRS'
            }
          : {})
      }
    };
  }

  // 2. Fallback to check staff collection if not in users
  const qStaff = query(collection(db, 'staff'), where('email', '==', normalizedEmail));
  const staffSnap = await getDocs(qStaff);
  if (!staffSnap.empty) {
    const docSnap = staffSnap.docs[0];
    const data = docSnap.data();
    const rawStatus = data.approvalStatus || data.approval_status || data.status || 'approved';
    let approvalStatus: 'approved' | 'pending' | 'rejected' | 'terminated' = 'approved';
    const cleanStatus = String(rawStatus).toLowerCase();
    if (cleanStatus === 'pending') approvalStatus = 'pending';
    else if (cleanStatus === 'declined' || cleanStatus === 'rejected') approvalStatus = 'rejected';
    else if (cleanStatus === 'terminated') approvalStatus = 'terminated';

    return {
      uid: docSnap.id,
      role: 'staff',
      approvalStatus,
      name: data.fullName || data.name || normalizedEmail.split('@')[0],
      data: { ...data, uid: docSnap.id, approvalStatus }
    };
  }

  // 3. Fallback to check students collection if not in users or staff
  const qStudents = query(collection(db, 'students'), where('email', '==', normalizedEmail));
  const studentsSnap = await getDocs(qStudents);
  if (!studentsSnap.empty) {
    const docSnap = studentsSnap.docs[0];
    const data = docSnap.data();
    const rawStatus = data.approvalStatus || data.approval_status || data.status || 'approved';
    let approvalStatus: 'approved' | 'pending' | 'rejected' | 'terminated' = 'approved';
    const cleanStatus = String(rawStatus).toLowerCase();
    if (cleanStatus === 'pending') approvalStatus = 'pending';
    else if (cleanStatus === 'declined' || cleanStatus === 'rejected') approvalStatus = 'rejected';
    else if (cleanStatus === 'terminated') approvalStatus = 'terminated';

    return {
      uid: docSnap.id,
      role: 'student',
      approvalStatus,
      name: data.fullName || data.name || normalizedEmail.split('@')[0],
      data: { ...data, uid: docSnap.id, approvalStatus }
    };
  }

  return null;
}

/**
 * Reusable authorization check for staff access
 */
export function canAccessStaff(user: { approvalStatus?: string; role?: string } | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return user.approvalStatus === 'approved';
}

/**
 * Automatically cleans up and normalizes database records for tonygists2@gmail.com,
 * tonygiststv@gmail.com, and other duplicate profiles.
 */
export async function normalizeAndCleanupDatabase(db: any): Promise<void> {
  try {
    // 0. Normalize tonygists@gmail.com (Super Admin — never student/staff)
    const adminEmail = 'tonygists@gmail.com';
    const qAdmin = query(collection(db, 'users'), where('email', '==', adminEmail));
    const snapAdmin = await getDocs(qAdmin);
    let canonicalAdmin: any = null;
    let canonicalAdminUid = 'GIAEHjdE3hPdJaMPw2Tow95qeoL2';

    if (!snapAdmin.empty) {
      const preferred =
        snapAdmin.docs.find((d) => String(d.data()?.role || '').toLowerCase() === 'admin' || d.id === canonicalAdminUid) ||
        snapAdmin.docs[0];
      canonicalAdmin = preferred.data();
      canonicalAdminUid = preferred.id;

      // Ensure every duplicate doc for tonygists@gmail.com is also repaired to admin
      for (const d of snapAdmin.docs) {
        const dData = d.data() || {};
        if (dData.role !== 'admin' || String(dData.regNumber || '').toUpperCase().startsWith('TG/STU/')) {
          await setDoc(doc(db, 'users', d.id), {
            uid: d.id,
            email: adminEmail,
            role: 'admin',
            approvalStatus: 'approved',
            name: dData.name && dData.name !== 'Tony Gists' ? dData.name : 'Tony Gists (Super Admin)',
            regNumber: dData.regNumber && !String(dData.regNumber).toUpperCase().startsWith('TG/STU/') ? dData.regNumber : 'TG/ADMIN/012',
            department: dData.department && dData.department !== 'Computer Science' ? dData.department : 'STUDENT AFFAIRS'
          }, { merge: true }).catch(() => {});
        }
      }
    }

    const existingAdminReg = String(canonicalAdmin?.regNumber || '').trim();
    const existingAdminDept = String(canonicalAdmin?.department || '').trim();
    await setDoc(doc(db, 'users', canonicalAdminUid), {
      uid: canonicalAdminUid,
      email: adminEmail,
      role: 'admin',
      approvalStatus: 'approved',
      name: canonicalAdmin?.name && canonicalAdmin.name !== 'Tony Gists' ? canonicalAdmin.name : 'Tony Gists (Super Admin)',
      regNumber: existingAdminReg && !existingAdminReg.toUpperCase().startsWith('TG/STU/') ? existingAdminReg : 'TG/ADMIN/012',
      department: existingAdminDept && existingAdminDept !== 'Computer Science' ? existingAdminDept : 'STUDENT AFFAIRS',
      joinedAt: canonicalAdmin?.joinedAt || '2026-06-09T13:46:59.723Z'
    }, { merge: true }).catch(() => {});

    // 1. Normalize tonygists2@gmail.com (student)
    const email2 = 'tonygists2@gmail.com';
    const q2 = query(collection(db, 'users'), where('email', '==', email2));
    const snap2 = await getDocs(q2);
    let canonicalUser2: any = null;
    let canonicalUid2 = 'ZXTfsP4pexUcSRPeAOKLK5D6pow2'; // Use existing UID from DB

    if (!snap2.empty) {
      canonicalUser2 = snap2.docs[0].data();
      canonicalUid2 = snap2.docs[0].id;
    }

    // Load from students collection to fetch student specific fields
    const qStud2 = query(collection(db, 'students'), where('email', '==', email2));
    const snapStud2 = await getDocs(qStud2);
    let studentData2: any = null;
    if (!snapStud2.empty) {
      studentData2 = snapStud2.docs[0].data();
    }

    // Merge student fields into canonical users/{uid}
    const mergedUser2 = {
      uid: canonicalUid2,
      email: email2,
      role: 'student',
      approvalStatus: canonicalUser2?.approvalStatus || studentData2?.approvalStatus || 'approved',
      name: canonicalUser2?.name || studentData2?.fullName || 'Favor',
      regNumber: canonicalUser2?.regNumber || studentData2?.studentId || 'TG/STU/2026/529636',
      department: canonicalUser2?.department || studentData2?.department || 'Chemistry',
      schoolId: canonicalUser2?.schoolId || studentData2?.schoolId || 'school_pb4p4jj',
      schoolName: canonicalUser2?.schoolName || studentData2?.schoolName || 'Tonygists',
      joinedAt: canonicalUser2?.joinedAt || studentData2?.createdAt || new Date().toISOString()
    };

    // Save canonical user record (never delete existing records)
    await setDoc(doc(db, 'users', canonicalUid2), mergedUser2, { merge: true });

    // 2. Normalize tonygiststv@gmail.com (staff)
    const emailTv = 'tonygiststv@gmail.com';
    const qTv = query(collection(db, 'users'), where('email', '==', emailTv));
    const snapTv = await getDocs(qTv);
    let canonicalUserTv: any = null;
    let canonicalUidTv = 'Tmx6eBpj61S1VZziz1kWis3dUCq2'; // Use existing UID from DB

    if (!snapTv.empty) {
      canonicalUserTv = snapTv.docs[0].data();
      canonicalUidTv = snapTv.docs[0].id;
    }

    // Load from staff collection to fetch staff specific fields
    const qStaffTv = query(collection(db, 'staff'), where('email', '==', emailTv));
    const snapStaffTv = await getDocs(qStaffTv);
    let staffDataTv: any = null;
    if (!snapStaffTv.empty) {
      staffDataTv = snapStaffTv.docs[0].data();
    }

    // Merge staff fields into canonical users/{uid}
    const canonicalApprovalStatus = canonicalUserTv?.approvalStatus || staffDataTv?.approvalStatus || 'approved';

    const mergedUserTv = {
      uid: canonicalUidTv,
      email: emailTv,
      role: 'staff',
      approvalStatus: canonicalApprovalStatus,
      name: canonicalUserTv?.name || staffDataTv?.fullName || 'Tony GISTS Tv',
      regNumber: canonicalUserTv?.regNumber || staffDataTv?.staffId || 'STF/2026/764322',
      staffId: canonicalUserTv?.staffId || staffDataTv?.staffId || 'STF/2026/764322',
      department: canonicalUserTv?.department || staffDataTv?.departmentName || 'General',
      departmentId: canonicalUserTv?.departmentId || staffDataTv?.departmentId || 'dept_1787333254167',
      schoolId: canonicalUserTv?.schoolId || staffDataTv?.schoolId || 'org_default',
      schoolName: canonicalUserTv?.schoolName || staffDataTv?.schoolName || 'Tonygists Smart Test Hub',
      joinedAt: canonicalUserTv?.joinedAt || staffDataTv?.createdAt || new Date().toISOString()
    };

    // Save canonical user record
    await setDoc(doc(db, 'users', canonicalUidTv), mergedUserTv, { merge: true });

    // Also sync staff records' approvalStatus non-destructively to prevent split-brain
    if (!snapStaffTv.empty) {
      for (const sDoc of snapStaffTv.docs) {
        await setDoc(doc(db, 'staff', sDoc.id), {
          approvalStatus: canonicalApprovalStatus
        }, { merge: true }).catch(() => {});
      }
    }

  } catch (err) {
    console.error('Error in database normalization migration:', err);
  }
}
