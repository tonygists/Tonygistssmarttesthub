import fetch from 'node-fetch';

async function checkStorage() {
  const bucket = "tonygists-smart-test-hub.firebasestorage.app";
  const url = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    console.log("Storage response status:", res.status);
    console.log("Storage response body:", JSON.stringify(data, null, 2));
  } catch (err: any) {
    console.error("Storage fetch error:", err);
  }
}

checkStorage();
