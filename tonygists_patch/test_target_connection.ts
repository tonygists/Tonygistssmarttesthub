import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs } from 'firebase/firestore';

const targetConfig = {
  apiKey: "AIzaSyCHmf00dgVtjTWxC4mlwj24LPhCaIjqk6I",
  authDomain: "tonygists-smart-test-hub.firebaseapp.com",
  projectId: "tonygists-smart-test-hub",
  storageBucket: "tonygists-smart-test-hub.firebasestorage.app",
  messagingSenderId: "180689358149",
  appId: "1:180689358149:web:8569be39be96327ad1022c"
};

async function testTarget() {
  console.log("Testing connection to target Firebase project:", targetConfig.projectId);
  try {
    const app = initializeApp(targetConfig, 'targetTest');
    const db = getFirestore(app);
    console.log("Initialized target Firestore, attempting getDocs from 'students' or 'test'...");
    const snap = await getDocs(collection(db, 'students'));
    console.log("SUCCESS! Target Firestore is reachable. Documents in 'students':", snap.size);
  } catch (err: any) {
    console.error("Target connection error:", err.code || err.message || err);
  }
}

testTarget().then(() => process.exit(0)).catch(err => {
  console.error(err);
  process.exit(1);
});
