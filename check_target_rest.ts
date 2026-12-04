import fetch from 'node-fetch';

async function checkFirestoreDatabase() {
  const projectId = "tonygists-smart-test-hub";
  const apiKey = "AIzaSyCHmf00dgVtjTWxC4mlwj24LPhCaIjqk6I";
  
  // 1. Test REST endpoint for Firestore
  const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/test?key=${apiKey}`;
  try {
    const res = await fetch(firestoreUrl);
    const data = await res.json();
    console.log("Firestore REST response status:", res.status);
    console.log("Firestore REST response body:", JSON.stringify(data, null, 2));
  } catch (err: any) {
    console.error("Fetch error:", err);
  }

  // 2. Test Firebase Auth REST endpoint (to verify project API key validity)
  const authUrl = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`;
  try {
    const res = await fetch(authUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true })
    });
    const data = await res.json();
    console.log("Auth REST response status:", res.status);
    console.log("Auth REST response body:", JSON.stringify(data, null, 2));
  } catch (err: any) {
    console.error("Auth test error:", err);
  }
}

checkFirestoreDatabase();
