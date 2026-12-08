/**
 * Firebase Web App Configuration
 * ---------------------------------------------------------------------------
 * Project: gen-lang-client-0122658901
 * Database ID: ai-studio-dailyreports-2b7da680-0597-4069-b73f-8a83133e0cd7
 *
 * To avoid triggering GitHub Secret Scanning with a literal Google API key in
 * source control, `apiKey` is left empty here and loaded at runtime from
 * `firebase-applet-config.json` (generated on Vercel from `FIREBASE_API_KEY`
 * via vercel.json, or already present locally in AI Studio).
 */

export const firebaseConfig = {
  apiKey: "",
  authDomain: "gen-lang-client-0122658901.firebaseapp.com",
  projectId: "gen-lang-client-0122658901",
  firestoreDatabaseId: "ai-studio-dailyreports-2b7da680-0597-4069-b73f-8a83133e0cd7",
  storageBucket: "gen-lang-client-0122658901.firebasestorage.app",
  messagingSenderId: "737535589036",
  appId: "1:737535589036:web:07d606810b1217ed3cfd09"
};

/**
 * Checks whether Firebase credentials have been configured.
 * @param {Record<string, string>} cfg
 * @returns {boolean}
 */
export function isFirebaseConfigured(cfg = firebaseConfig) {
  const required = [cfg.apiKey, cfg.authDomain, cfg.projectId, cfg.appId];
  return required.every(
    (val) => typeof val === "string" && val.trim() !== "" && !val.includes("YOUR_")
  );
}

/**
 * Resolves the active Firebase config at runtime without hardcoding `apiKey`
 * in committed source files.
 * @returns {Promise<typeof firebaseConfig>}
 */
export async function loadFirebaseConfig() {
  if (isFirebaseConfigured(firebaseConfig)) {
    return firebaseConfig;
  }
  try {
    const res = await fetch("./firebase-applet-config.json", { cache: "no-store" });
    if (res.ok) {
      const runtimeCfg = await res.json();
      const merged = { ...firebaseConfig, ...runtimeCfg };
      if (typeof merged.apiKey === "string") {
        merged.apiKey = merged.apiKey.trim();
      }
      return merged;
    }
  } catch {
    // Fall back to static config when runtime JSON is absent
  }
  return firebaseConfig;
}
