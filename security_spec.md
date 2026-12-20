# Tonygists Smart Test Hub (STH) — Security Specification

This document outlines the security architecture, data invariants, and access-control specifications for the Tonygists Smart Test Hub (STH) educational technology and assessment platform.

## 1. Data Invariants

1. **System Administration Boundary**:
   - Only validated administrators (such as `tonygists@gmail.com`) are allowed to create, edit, or delete `exams` and `questions`.
   - Admin roles cannot be self-assigned. All user profiles with `role == 'admin'` must be validated.
   
2. **Student Submission Boundaries**:
   - A student can create their own `userId` document under `/users/{userId}` as `role == 'student'`. They are forbidden from setting their role as `admin`.
   - A student is strictly forbidden from editing an existing profile field once created, specifically `role`.
   - Students can ONLY read active exams (`isActive == true`). They are forbidden from viewing questions directly from the admin database if separate, but since exams are in Firestore under `/exams/{examId}/questions`, the rules must allow students to read questions ONLY if the parent exam is `isActive == true` and they are logged in.
   
3. **Double Submission & Result Protection**:
   - A student can submit an exam result under `/exam_results/{resultId}` where the `studentId` matches their authenticated `uid`.
   - Once an `exam_result` is created, it is **IMMUTABLE** (write-once, no updates allowed) to prevent post-submission tampering.
   
4. **Attendance Logging**:
   - Students can log their own online attendance under `/attendance/{attendanceId}` where the `studentId` matches their authenticated `uid`.
   - Attendance entries must utilize the exact server timestamp matching for consistency.

---

## 2. The "Dirty Dozen" Threat Payloads

Here are twelve highly malicious payloads designed to breach our CBT system, all of which will be halted and rejected by the Firestore Rules:

1. **Attempted Self-Promotion to Admin on Creation**:
   - Payload: `create /users/hacker123` with `{uid: "hacker123", email: "hacker@gmail.com", role: "admin", name: "Hacker"}`
   - Result: `PERMISSION_DENIED`

2. **Self-Promotion via Modification**:
   - Payload: `update /users/student456` with `{role: "admin"}` (when they were previously a `student`).
   - Result: `PERMISSION_DENIED`

3. **Writing Other Students' Profile**:
   - Payload: `create /users/someone_else` with student `A`'s auth token.
   - Result: `PERMISSION_DENIED`

4. **Exam Fabrication as a Student**:
   - At path `/exams/cheated_test`: student tries to create a custom exam with custom pass scores.
   - Result: `PERMISSION_DENIED`

5. **Student Deleting/Editing Exam Content**:
   - At path `/exams/real_exam_101`: student attempts to delete or alter the questions or passing thresholds.
   - Result: `PERMISSION_DENIED`

6. **Direct Question Injection**:
   - Student attempts to post a question under an active exam where they can change correctOption to "A" for easier cheating.
   - Result: `PERMISSION_DENIED`

7. **Tampering with Another Student's Exam Result**:
   - Student `B` attempts to update or submit student `A`'s results sheet.
   - Result: `PERMISSION_DENIED`

8. **Overwriting Submitted Score**:
   - After scoring 30%, Student `A` sends an `update` to `/exam_results/my_result` to change `score` to `100` and `percentage` to `100` and `passed` to `true`.
   - Result: `PERMISSION_DENIED` (Results are immutable)

9. **Spoofing Attendance for Another Student**:
   - Student `A` attempts to sign in attendance for Student `B` using `studentId: "studentB"`.
   - Result: `PERMISSION_DENIED`

10. **Tampering with Logged Attendance History**:
    - Student attempts to alter previous day's attendance status or date.
    - Result: `PERMISSION_DENIED` (No updates or deletes on historical entries)

11. **Admin Key Poisoning / ID Character Poisoning**:
    - Injecting a massive 400KB junk ID containing dangerous scripts to break system storage.
    - Result: `PERMISSION_DENIED` (Halted by string size limitations and RegExp check)

12. **Bypassing Verification Check**:
    - Using an unverified email token to gain access to write or delete admin-controlled exams.
    - Result: `PERMISSION_DENIED` (Mandatory verified emails or specific check gates)

---

## 3. Test specifications

The Firebase security system will enforce that:
- Any attempts to create collections or documents without satisfying the `isValidId` check are blocked.
- Admin rules allow `tonygists@gmail.com` (verified) full creation and write capabilities.
- All student results schema are checked on creation and locked down on update.
