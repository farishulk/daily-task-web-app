/**
 * Firebase Web App Configuration
 * ---------------------------------------------------------------------------
 * Replace the placeholder strings below with the config values from your
 * Firebase Console:
 *   Project Settings -> General -> Your apps -> Web app -> SDK setup and configuration
 *
 * All values here are public client identifiers (safe to commit in a static site).
 * Access control is enforced by Google Sign-In + firestore.rules on the server.
 */

export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_FIREBASE_APP_ID"
};

/**
 * Checks whether the placeholder values above have been replaced with real
 * Firebase project credentials.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const values = Object.values(firebaseConfig);
  return values.every(
    (val) => typeof val === "string" && val.trim() !== "" && !val.includes("YOUR_")
  );
}
