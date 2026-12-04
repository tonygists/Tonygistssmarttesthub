import { copyFileSync, readFileSync } from 'fs';

console.log("Switching application configuration to tonygists-smart-test-hub...");
copyFileSync('./target-firebase-config.json', './firebase-applet-config.json');
console.log("Updated firebase-applet-config.json with tonygists-smart-test-hub credentials.");
console.log("Current active config:\n", readFileSync('./firebase-applet-config.json', 'utf-8'));
