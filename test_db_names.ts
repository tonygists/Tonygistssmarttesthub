import fetch from 'node-fetch';

async function testDatabases() {
  const projectId = "tonygists-smart-test-hub";
  const apiKey = "AIzaSyCHmf00dgVtjTWxC4mlwj24LPhCaIjqk6I";
  
  // Try default and common names
  const testNames = [
    "(default)",
    "tonygists-smart-test-hub",
    "ai-studio-tonygistssmartte-bf0106b2-f427-4750-82ec-28adc7be01fd"
  ];
  
  for (const name of testNames) {
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${name}/documents?key=${apiKey}`;
    try {
      const res = await fetch(url);
      const data = await res.json();
      console.log(`Database [${name}] HTTP Status:`, res.status);
      if (res.status !== 404) {
        console.log(`Database [${name}] Response:`, JSON.stringify(data));
      } else {
        console.log(`Database [${name}] Error:`, (data as any).error?.message);
      }
    } catch (e: any) {
      console.error(e);
    }
  }
}

testDatabases();
