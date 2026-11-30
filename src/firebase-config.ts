// Firebase web config for sync between devices. These values are public identifiers, not secrets:
// access is protected by Firebase Authentication and the Firestore security rules (firestore.rules).
// null = sync not configured; the app works offline on each device.
import type { FirebaseOptions } from "firebase/app";

export const firebaseConfig: FirebaseOptions | null = {
  apiKey: "AIzaSyDTjJGmx4SGFCIQ2HWVf5H80zEFsTgyfm0",
  authDomain: "sacrilegon-app.firebaseapp.com",
  projectId: "sacrilegon-app",
  storageBucket: "sacrilegon-app.firebasestorage.app",
  messagingSenderId: "231923632630",
  appId: "1:231923632630:web:877eefe91ac62e6be31fd7",
};
