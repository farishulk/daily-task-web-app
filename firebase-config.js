/**
 * Firebase Web App Configuration
 * ---------------------------------------------------------------------------
 * Provisioned for project: gen-lang-client-0122658901
 * Database ID: ai-studio-dailyreports-2b7da680-0597-4069-b73f-8a83133e0cd7
 *
 * All values here are public client identifiers (safe to commit in a static site).
 * Access control is enforced by Google Sign-In + firestore.rules on the server.
 */

export const firebaseConfig = {
  apiKey: "AIzaSyBL7US3q2zyDTMgiZzHg9CNGktYc3gOdoE",
  authDomain: "gen-lang-client-0122658901.firebaseapp.com",
  projectId: "gen-lang-client-0122658901",
  firestoreDatabaseId: "ai-studio-dailyreports-2b7da680-0597-4069-b73f-8a83133e0cd7",
  storageBucket: "gen-lang-client-0122658901.firebasestorage.app",
  messagingSenderId: "737535589036",
  appId: "1:737535589036:web:07d606810b1217ed3cfd09"
};

/**
 * Checks whether Firebase credentials have been configured.
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const required = [
    firebaseConfig.apiKey,
    firebaseConfig.authDomain,
    firebaseConfig.projectId,
    firebaseConfig.appId
  ];
  return required.every(
    (val) => typeof val === "string" && val.trim() !== "" && !val.includes("YOUR_")
  );
}
