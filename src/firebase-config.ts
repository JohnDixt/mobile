// Firebase web config for sync between devices. These values are public identifiers, not secrets:
// access is protected by Firebase Authentication and the Firestore security rules (see README).
// null = sync not configured yet; the app works offline on each device.
import type { FirebaseOptions } from "firebase/app";

export const firebaseConfig: FirebaseOptions | null = null;
