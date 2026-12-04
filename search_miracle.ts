import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, query, where } from 'firebase/firestore';
import { readFileSync } from 'fs';

const firebaseConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function main() {
  console.log("Searching for Miracle Abayomi in 'students' collection...");
  const studentsSnap = await getDocs(collection(db, 'students'));
  studentsSnap.forEach(doc => {
    const data = doc.data();
    const fullName = String(data.fullName || data.name || '').toLowerCase();
    if (fullName.includes('miracle') || fullName.includes('abayomi')) {
      console.log("MATCHING STUDENT:", doc.id, "=>", JSON.stringify(data, null, 2));
    }
  });

  console.log("Searching for 'Miracle Abayomi' inside exam_results...");
  const resultsSnap = await getDocs(collection(db, 'exam_results'));
  resultsSnap.forEach(doc => {
    const data = doc.data();
    const studentName = String(data.studentName || '').toLowerCase();
    if (studentName.includes('miracle') || studentName.includes('abayomi')) {
      console.log("MATCHING EXAM RESULT:", doc.id, "=>", JSON.stringify(data, null, 2));
    }
  });

  console.log("Done.");
  process.exit(0);
}

setTimeout(() => {
  console.log("Timeout reached");
  process.exit(0);
}, 8000);

main().catch(console.error);
