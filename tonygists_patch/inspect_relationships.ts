import { readFileSync } from 'fs';

const backup = JSON.parse(readFileSync('./backup_tonygists_smarttest_hub.json', 'utf-8'));

console.log("=== USERS IN SYSTEM ===");
const users = backup.collections.users || {};
for (const [uid, user] of Object.entries(users)) {
  const u = user as any;
  console.log(`User UID: ${uid} | email: ${u.email} | name: ${u.name} | role: ${u.role}`);
}

console.log("\n=== STUDENTS IN SYSTEM ===");
const students = backup.collections.students || {};
for (const [docId, student] of Object.entries(students)) {
  const s = student as any;
  console.log(`Doc ID: ${docId} | UID: ${s.uid || 'none'} | email: ${s.email} | name: ${s.fullName}`);
}

console.log("\n=== EXAM RESULTS SAMPLE ===");
const results = backup.collections.exam_results || {};
let rCount = 0;
for (const [id, r] of Object.entries(results)) {
  const res = r as any;
  if (rCount++ < 5) {
    console.log(`Result [${id}]: studentId="${res.studentId}", email="${res.studentEmail}", exam="${res.examTitle}", score=${res.score}/${res.maxScore} (${res.percentage}%)`);
  }
}
