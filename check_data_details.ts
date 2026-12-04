import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';

const firebaseConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function main() {
  console.log("=== CHECKING STUDENT PROFILES ===");
  const studentsSnap = await getDocs(collection(db, 'students'));
  studentsSnap.forEach(d => {
    const data = d.data();
    if (data.fullName?.toLowerCase().includes("miracle") || data.email?.toLowerCase().includes("redsapaya")) {
      console.log(`Student ID: ${d.id}`);
      console.log(`fullName: "${data.fullName}"`);
      console.log(`email: "${data.email}"`);
      console.log(`signature exists?: ${!!data.signature}`);
      if (data.signature) {
        console.log(`signature (first 100 chars): "${data.signature.substring(0, 100)}"`);
      }
    }
  });

  console.log("\n=== CHECKING EXAM RESULTS ===");
  const resultsSnap = await getDocs(collection(db, 'exam_results'));
  resultsSnap.forEach(d => {
    const data = d.data();
    if (data.studentName?.toLowerCase().includes("miracle") || data.studentEmail?.toLowerCase().includes("redsapaya")) {
      console.log(`Result ID: ${d.id}`);
      console.log(`studentName: "${data.studentName}"`);
      console.log(`studentEmail: "${data.studentEmail}"`);
      console.log(`examTitle: "${data.examTitle}"`);
      console.log(`isTranscriptShared: ${data.isTranscriptShared}`);
    }
  });
  process.exit(0);
}

setTimeout(() => {
  console.log("Timed out");
  process.exit(0);
}, 6000);

main().catch(console.error);
