import { readFileSync } from 'fs';

const backup = JSON.parse(readFileSync('./backup_tonygists_smarttest_hub.json', 'utf-8'));

console.log("=== INSPECTING STUDENTS MEDIA ===");
for (const [id, student] of Object.entries(backup.collections.students)) {
  const s = student as any;
  console.log(`Student [${id}]: name="${s.fullName}", regNo="${s.regNumber}"`);
  if (s.passportPhoto) {
    console.log(`  passportPhoto type: ${s.passportPhoto.startsWith('data:') ? 'base64 data URL' : s.passportPhoto.substring(0, 50)}`);
  }
  if (s.signature) {
    console.log(`  signature type: ${s.signature.startsWith('data:') ? 'base64 data URL' : s.signature.substring(0, 50)}`);
  }
}

console.log("\n=== INSPECTING USERS MEDIA ===");
for (const [id, user] of Object.entries(backup.collections.users)) {
  const u = user as any;
  if (u.passportPhoto) {
    console.log(`User [${id}] (${u.email}): passportPhoto type: ${u.passportPhoto.startsWith('data:') ? 'base64 data URL' : u.passportPhoto.substring(0, 50)}`);
  }
}

console.log("\n=== INSPECTING SCHOOLS MEDIA ===");
for (const [id, school] of Object.entries(backup.collections.schools)) {
  const sc = school as any;
  if (sc.logo) {
    console.log(`School [${id}] (${sc.name}): logo type: ${sc.logo.startsWith('data:') ? 'base64 data URL' : sc.logo.substring(0, 50)}`);
  }
}
