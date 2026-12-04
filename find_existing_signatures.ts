import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import { readFileSync } from 'fs';

const firebaseConfig = JSON.parse(readFileSync('./firebase-applet-config.json', 'utf-8'));
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function main() {
  console.log("Searching for profiles with signatures...");
  const snap = await getDocs(collection(db, 'students'));
  let found = 0;
  snap.forEach(doc => {
    const data = doc.data();
    if (data.signature) {
      console.log(`Document ${doc.id} (${data.name || data.fullName}) has a signature of length: ${data.signature.length}`);
      console.log(`Prefix: ${data.signature.substring(0, 50)}`);
      found++;
    }
  });
  console.log(`Done. Found ${found} signatures.`);
  process.exit(0);
}

main().catch(console.error);
