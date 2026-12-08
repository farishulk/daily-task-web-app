// ============================================================================
// Daily Reports — Main Application Module (Vanilla ES Modules + Firebase v10)
// ============================================================================

import { isFirebaseConfigured, loadFirebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// ============================================================================
// 1. CONFIGURATION & EASY-TO-EDIT CONSTANTS
// ============================================================================

/**
 * IMPORTANT: REPLACE THIS WITH YOUR OWNER GOOGLE EMAIL (lowercase).
 * Must match ownerEmail() in firestore.rules!
 * When this Google account signs in for the first time, the app automatically
 * creates its /users/{email} document with role "super_admin".
 */
const OWNER_EMAIL = "faris.s@powercommerce.com";

/**
 * Edit task status dropdown options and quick-pick note chips right here.
 */
const TASK_CONFIG = {
  STATUS_OPTIONS: [
    { value: "", label: "— Select status —" },
    { value: "DONE", label: "DONE" },
    { value: "DONE in preview theme", label: "DONE in preview theme" },
    { value: "DONE in preview", label: "DONE in preview" },
    { value: "In progress", label: "In progress" }
  ],
  NOTE_CHIPS: [
    "Waiting for approval for deployment",
    "Waiting for feedback"
  ]
};

const ROLE_LABELS = {
  super_admin: "Super Admin",
  admin: "Admin",
  user: "Developer"
};

const THEME_STORAGE_KEY = "daily_reports_theme";
const DRAFT_PREFIX = "daily_reports_draft_";

// ============================================================================
// 2. FIREBASE INITIALIZATION
// ============================================================================

let firebaseReady = false;
let auth = null;
let db = null;
let googleProvider = null;

const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write"
});

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid || null,
      email: auth?.currentUser?.email || null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId || null,
      providerInfo: (auth?.currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId,
        email: provider.email
      }))
    },
    operationType,
    path
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

// ============================================================================
// 3. APPLICATION STATE & IN-MEMORY CACHE
// ============================================================================

const state = {
  authUser: null,
  userProfile: null,
  currentView: "today",

  // Editor state
  editorDate: getTodayYYYYMMDD(),
  editingTarget: null, // null = editing own report; or { userId, userEmail, userName, date }
  existingReportCreatedAt: null,
  hasSavedReportForDate: false,
  doneItems: [],
  plannedItems: [],
  draftRestored: false,

  // Export state
  exportTimeMode: "single", // "single" | "range"
  exportPeopleMode: "team", // "team" | "single"
  exportFormat: "plain", // "plain" | "markdown" | "rich"
  exportLastOutput: { plain: "", richContainer: null },

  // In-memory cache to minimize Firestore reads on the Spark free plan
  cache: {
    myReports: null, // Array<Report> | null
    teamReportsByRange: new Map(), // key: `${from}_${to}` -> Array<Report>
    users: null // Array<UserProfile> | null
  }
};

let draftSaveTimer = null;
let confirmResolver = null;

// ============================================================================
// 4. DOM ELEMENT REFERENCES
// ============================================================================

const els = {
  screenLoading: document.getElementById("screen-loading"),
  screenLogin: document.getElementById("screen-login"),
  screenNoAccess: document.getElementById("screen-no-access"),
  appShell: document.getElementById("app-shell"),

  firebaseSetupWarning: document.getElementById("firebase-setup-warning"),
  btnGoogleSignin: document.getElementById("btn-google-signin"),
  loginError: document.getElementById("login-error"),

  noAccessReason: document.getElementById("no-access-reason"),
  noAccessEmail: document.getElementById("no-access-email"),
  btnNoAccessSignout: document.getElementById("btn-no-access-signout"),

  headerUserName: document.getElementById("header-user-name"),
  btnSignout: document.getElementById("btn-signout"),
  btnMobileMenu: document.getElementById("btn-mobile-menu"),
  mobileNav: document.getElementById("mobile-nav"),
  brandHomeLink: document.getElementById("brand-home-link"),

  // Views
  views: {
    today: document.getElementById("view-today"),
    history: document.getElementById("view-history"),
    team: document.getElementById("view-team"),
    people: document.getElementById("view-people"),
    export: document.getElementById("view-export")
  },

  // Today / Editor
  editingTeammateBanner: document.getElementById("editing-teammate-banner"),
  editingTeammateText: document.getElementById("editing-teammate-text"),
  btnCancelTeammateEdit: document.getElementById("btn-cancel-teammate-edit"),
  draftRestoredBanner: document.getElementById("draft-restored-banner"),
  btnDiscardDraft: document.getElementById("btn-discard-draft"),
  editorDateInput: document.getElementById("editor-date-input"),
  editorDateDisplay: document.getElementById("editor-date-display"),
  btnFillYesterday: document.getElementById("btn-fill-yesterday"),
  reportForm: document.getElementById("report-form"),
  doneList: document.getElementById("done-list"),
  plannedList: document.getElementById("planned-list"),
  btnAddDone: document.getElementById("btn-add-done"),
  btnAddPlanned: document.getElementById("btn-add-planned"),
  editorSaveHint: document.getElementById("editor-save-hint"),
  btnDeleteCurrentReport: document.getElementById("btn-delete-current-report"),
  btnSaveReport: document.getElementById("btn-save-report"),

  // My Reports
  historyFrom: document.getElementById("history-from"),
  historyTo: document.getElementById("history-to"),
  btnHistoryClear: document.getElementById("btn-history-clear"),
  btnHistoryRefresh: document.getElementById("btn-history-refresh"),
  historyList: document.getElementById("history-list"),

  // Team
  teamFrom: document.getElementById("team-from"),
  teamTo: document.getElementById("team-to"),
  teamDevFilter: document.getElementById("team-dev-filter"),
  teamSearch: document.getElementById("team-search"),
  btnTeamToday: document.getElementById("btn-team-today"),
  btnTeamWeek: document.getElementById("btn-team-week"),
  btnTeamRefresh: document.getElementById("btn-team-refresh"),
  teamCountSummary: document.getElementById("team-count-summary"),
  teamList: document.getElementById("team-list"),

  // People
  addPersonForm: document.getElementById("add-person-form"),
  personEmailInput: document.getElementById("person-email-input"),
  personNameInput: document.getElementById("person-name-input"),
  personRoleSelect: document.getElementById("person-role-select"),
  btnAddPerson: document.getElementById("btn-add-person"),
  btnPeopleRefresh: document.getElementById("btn-people-refresh"),
  peopleList: document.getElementById("people-list"),

  // Export
  exportSingleDateWrap: document.getElementById("export-single-date-wrap"),
  exportSingleDate: document.getElementById("export-single-date"),
  exportSingleDateDdmm: document.getElementById("export-single-date-ddmm"),
  exportRangeWrap: document.getElementById("export-range-wrap"),
  exportFromDate: document.getElementById("export-from-date"),
  exportToDate: document.getElementById("export-to-date"),
  exportPeopleScopeWrap: document.getElementById("export-people-scope-wrap"),
  exportDevSelectWrap: document.getElementById("export-dev-select-wrap"),
  exportDevSelect: document.getElementById("export-dev-select"),
  exportIncludeDesc: document.getElementById("export-include-desc"),
  btnExportGenerate: document.getElementById("btn-export-generate"),
  exportPreviewMeta: document.getElementById("export-preview-meta"),
  btnExportCopy: document.getElementById("btn-export-copy"),
  btnExportDownload: document.getElementById("btn-export-download"),
  exportPreviewBox: document.getElementById("export-preview-box"),

  // Modal & Toast
  confirmModal: document.getElementById("confirm-modal"),
  confirmModalTitle: document.getElementById("confirm-modal-title"),
  confirmModalMessage: document.getElementById("confirm-modal-message"),
  confirmModalCancel: document.getElementById("confirm-modal-cancel"),
  confirmModalOk: document.getElementById("confirm-modal-ok"),
  toastContainer: document.getElementById("toast-container")
};

// ============================================================================
// 5. DATE, URL, THEME & SAFE DOM UTILITIES
// ============================================================================

function getTodayYYYYMMDD() {
  const now = new Date();
  return toYYYYMMDD(now);
}

function getOffsetYYYYMMDD(daysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return toYYYYMMDD(d);
}

function toYYYYMMDD(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateDDMMYYYY(yyyyMmDd) {
  if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return yyyyMmDd || "";
  const [y, m, d] = yyyyMmDd.split("-");
  return `${d}-${m}-${y}`;
}

function formatDateWithWeekday(yyyyMmDd) {
  if (!yyyyMmDd || !/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return "";
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const weekday = dt.toLocaleDateString("en-US", { weekday: "long" });
  return `${formatDateDDMMYYYY(yyyyMmDd)} · ${weekday}`;
}

/**
 * Validates that a URL is empty OR uses http:// or https://.
 * Returns normalized href string, "" if empty, or null if invalid/unsafe.
 */
function sanitizeHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Safe DOM element builder. Never accepts raw HTML for user content.
 */
function createEl(tag, { className, text, attrs } = {}) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) {
        el.setAttribute(k, String(v));
      }
    }
  }
  return el;
}

/**
 * Renders a task title as a clickable hyperlink if a safe http(s) URL exists,
 * or plain text if no URL is set. Raw URLs are never shown as visible text.
 */
function createTaskTitleNode(title, url, className = "") {
  const safeUrl = sanitizeHttpUrl(url);
  if (safeUrl) {
    return createEl("a", {
      className: `task-link ${className}`.trim(),
      text: title,
      attrs: {
        href: safeUrl,
        target: "_blank",
        rel: "noopener noreferrer"
      }
    });
  }
  return createEl("span", {
    className: `task-title-text ${className}`.trim(),
    text: title
  });
}

function getStatusPillClass(status) {
  switch (status) {
    case "DONE":
      return "pill pill-done";
    case "DONE in preview theme":
      return "pill pill-preview-theme";
    case "DONE in preview":
      return "pill pill-preview";
    case "In progress":
      return "pill pill-progress";
    default:
      return "pill";
  }
}

function showToast(message, type = "info", durationMs = 4000) {
  const toast = createEl("div", {
    className: `toast toast-${type}`,
    attrs: { role: type === "error" ? "alert" : "status" }
  });
  const textSpan = createEl("span", { text: message });
  const closeBtn = createEl("button", {
    className: "toast-close",
    text: "×",
    attrs: { type: "button", "aria-label": "Dismiss message" }
  });
  closeBtn.addEventListener("click", () => toast.remove());
  toast.append(textSpan, closeBtn);
  els.toastContainer.appendChild(toast);

  if (durationMs > 0) {
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, durationMs);
  }
}

function openConfirmModal({ title, message, confirmLabel = "Confirm", danger = true }) {
  els.confirmModalTitle.textContent = title;
  els.confirmModalMessage.textContent = message;
  els.confirmModalOk.textContent = confirmLabel;
  els.confirmModalOk.className = danger ? "btn btn-danger" : "btn btn-primary";
  els.confirmModal.hidden = false;
  els.confirmModalCancel.focus();

  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function closeConfirmModal(result) {
  els.confirmModal.hidden = true;
  if (confirmResolver) {
    const resolve = confirmResolver;
    confirmResolver = null;
    resolve(result);
  }
}

function setButtonLoading(btn, isLoading, loadingText, defaultText) {
  btn.disabled = isLoading;
  btn.textContent = isLoading ? loadingText : defaultText;
}

// ============================================================================
// 6. THEME MANAGEMENT (LIGHT / DARK)
// ============================================================================

function initThemeToggles() {
  renderThemeIcons();
  document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      const next = isDark ? "light" : "dark";
      if (next === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
      } else {
        document.documentElement.removeAttribute("data-theme");
      }
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors in restricted contexts
      }
      renderThemeIcons();
    });
  });
}

function renderThemeIcons() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.querySelectorAll(".theme-toggle-btn").forEach((btn) => {
    btn.replaceChildren(createThemeSvg(isDark));
    btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("title", isDark ? "Switch to light mode" : "Switch to dark mode");
  });
}

function createThemeSvg(isDark) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  if (isDark) {
    // Sun icon
    const circle = document.createElementNS(ns, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "4");
    svg.appendChild(circle);
    const rays = [
      [12, 2, 12, 4], [12, 20, 12, 22], [4.93, 4.93, 6.34, 6.34],
      [17.66, 17.66, 19.07, 19.07], [2, 12, 4, 12], [20, 12, 22, 12],
      [6.34, 17.66, 4.93, 19.07], [19.07, 4.93, 17.66, 6.34]
    ];
    for (const [x1, y1, x2, y2] of rays) {
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(x1));
      line.setAttribute("y1", String(y1));
      line.setAttribute("x2", String(x2));
      line.setAttribute("y2", String(y2));
      svg.appendChild(line);
    }
  } else {
    // Moon icon
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z");
    svg.appendChild(path);
  }
  return svg;
}

// ============================================================================
// 7. LOCAL DRAFT AUTOSAVE
// ============================================================================

function getDraftStorageKey(uid, date) {
  return `${DRAFT_PREFIX}${uid}_${date}`;
}

function saveDraftNow() {
  if (!state.authUser) return;
  const targetUid = state.editingTarget ? state.editingTarget.userId : state.authUser.uid;
  const key = getDraftStorageKey(targetUid, state.editorDate);
  try {
    const payload = {
      doneItems: state.doneItems,
      plannedItems: state.plannedItems,
      savedAt: Date.now()
    };
    localStorage.setItem(key, JSON.stringify(payload));
    els.editorSaveHint.textContent = "Draft autosaved locally.";
  } catch {
    // Ignore quota errors
  }
}

function scheduleDraftSave() {
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveDraftNow, 300);
}

function loadDraftFromStorage(uid, date) {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(uid, date));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.doneItems) && Array.isArray(parsed.plannedItems)) {
      return parsed;
    }
  } catch {
    // Ignore malformed drafts
  }
  return null;
}

function clearDraftFromStorage(uid, date) {
  clearTimeout(draftSaveTimer);
  try {
    localStorage.removeItem(getDraftStorageKey(uid, date));
  } catch {
    // Ignore
  }
}

// ============================================================================
// 8. SCREEN & VIEW ROUTING
// ============================================================================

function showScreen(screenName) {
  els.screenLoading.hidden = screenName !== "loading";
  els.screenLogin.hidden = screenName !== "login";
  els.screenNoAccess.hidden = screenName !== "no-access";
  els.appShell.hidden = screenName !== "app";
}

function isStaffAdmin() {
  return state.userProfile && (state.userProfile.role === "admin" || state.userProfile.role === "super_admin");
}

function isSuperAdmin() {
  return state.userProfile && state.userProfile.role === "super_admin";
}

function updateRoleNavigation() {
  const adminVisible = isStaffAdmin();
  document.querySelectorAll(".admin-only").forEach((el) => {
    el.hidden = !adminVisible;
  });
}

async function navigateTo(viewName, updateHash = true) {
  const allowedViews = ["today", "history", "export"];
  if (isStaffAdmin()) {
    allowedViews.push("team", "people");
  }
  const targetView = allowedViews.includes(viewName) ? viewName : "today";
  state.currentView = targetView;

  for (const [name, section] of Object.entries(els.views)) {
    section.hidden = name !== targetView;
  }

  document.querySelectorAll(".nav-link[data-nav]").forEach((btn) => {
    if (btn.dataset.nav === targetView) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });

  // Close mobile drawer
  els.mobileNav.classList.remove("is-open");
  els.btnMobileMenu.setAttribute("aria-expanded", "false");

  if (updateHash) {
    const hashMap = {
      today: "#today",
      history: "#my-reports",
      team: "#team",
      people: "#people",
      export: "#export"
    };
    if (window.location.hash !== hashMap[targetView]) {
      history.replaceState(null, "", hashMap[targetView]);
    }
  }

  // Trigger view data loading
  if (targetView === "history") {
    await loadMyReportsView();
  } else if (targetView === "team") {
    await loadTeamView();
  } else if (targetView === "people") {
    await loadPeopleView();
  } else if (targetView === "export") {
    await initAndRenderExportView();
  }
}

function getViewFromHash() {
  const h = window.location.hash.toLowerCase();
  if (h === "#my-reports") return "history";
  if (h === "#team") return "team";
  if (h === "#people") return "people";
  if (h === "#export") return "export";
  return "today";
}

// ============================================================================
// 9. AUTHENTICATION & ALLOWLIST BOOTSTRAP
// ============================================================================

async function handleSignedInUser(user) {
  showScreen("loading");
  state.authUser = user;
  clearAllCaches();

  const email = (user.email || "").trim().toLowerCase();
  const ownerLower = OWNER_EMAIL.trim().toLowerCase();

  try {
    const userPath = `users/${email}`;
    const userRef = doc(db, "users", email);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }

    // Bootstrap owner super_admin if first login
    if (!userSnap.exists() && email === ownerLower) {
      const bootstrapDoc = {
        email,
        displayName: (user.displayName || email.split("@")[0]).slice(0, 120),
        role: "super_admin",
        active: true,
        createdAt: serverTimestamp()
      };
      try {
        await setDoc(userRef, bootstrapDoc);
        userSnap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }
    }

    if (!userSnap.exists()) {
      state.userProfile = null;
      els.noAccessEmail.textContent = email;
      els.noAccessReason.textContent =
        "Your Google account is not on the allowlist yet. Ask your admin to add your email, then refresh this page.";
      showScreen("no-access");
      return;
    }

    const profile = userSnap.data();
    if (profile.active !== true) {
      state.userProfile = null;
      els.noAccessEmail.textContent = email;
      els.noAccessReason.textContent =
        "Your account has been deactivated by an admin. Ask your admin if you need access restored.";
      showScreen("no-access");
      return;
    }

    // Sync displayName on first sign-in if admin invited without a name
    if ((!profile.displayName || !profile.displayName.trim()) && user.displayName) {
      try {
        await updateDoc(userRef, { displayName: user.displayName });
        profile.displayName = user.displayName;
      } catch {
        // Non-blocking
      }
    }

    state.userProfile = profile;
    els.headerUserName.textContent = profile.displayName || profile.email;
    updateRoleNavigation();

    // Initialize defaults for Today, Team, and Export
    state.editorDate = getTodayYYYYMMDD();
    state.editingTarget = null;
    els.editorDateInput.value = state.editorDate;
    els.teamFrom.value = getTodayYYYYMMDD();
    els.teamTo.value = getTodayYYYYMMDD();
    els.exportSingleDate.value = getTodayYYYYMMDD();
    els.exportFromDate.value = getOffsetYYYYMMDD(-6);
    els.exportToDate.value = getTodayYYYYMMDD();

    await loadEditorForCurrentDate();
    showScreen("app");
    await navigateTo(getViewFromHash(), false);
  } catch (err) {
    console.error("Error verifying allowlist:", err);
    showScreen("login");
    els.loginError.textContent =
      "Could not verify your account with Firestore. Check your Firebase config and Firestore rules.";
    els.loginError.hidden = false;
  }
}

function clearAllCaches() {
  state.cache.myReports = null;
  state.cache.teamReportsByRange.clear();
  state.cache.users = null;
}

// ============================================================================
// 10. FIRESTORE DATA ACCESS (EFFICIENT & INDEX-FREE)
// ============================================================================

async function fetchMyReports(forceRefresh = false) {
  if (!forceRefresh && state.cache.myReports !== null) {
    return state.cache.myReports;
  }
  try {
    const q = query(
      collection(db, "reports"),
      where("userId", "==", state.authUser.uid),
      limit(500)
    );
    const snap = await getDocs(q);
    const reports = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    reports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    state.cache.myReports = reports;
    return reports;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "reports");
  }
}

async function fetchReportsForUser(uid) {
  if (uid === state.authUser.uid) {
    return fetchMyReports(false);
  }
  try {
    const q = query(
      collection(db, "reports"),
      where("userId", "==", uid),
      limit(500)
    );
    const snap = await getDocs(q);
    const reports = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    reports.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return reports;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "reports");
  }
}

async function fetchTeamReportsRange(fromDate, toDate, forceRefresh = false) {
  const key = `${fromDate}_${toDate}`;
  if (!forceRefresh && state.cache.teamReportsByRange.has(key)) {
    return state.cache.teamReportsByRange.get(key);
  }

  try {
    let q;
    if (fromDate === toDate) {
      q = query(
        collection(db, "reports"),
        where("date", "==", fromDate),
        limit(500)
      );
    } else {
      q = query(
        collection(db, "reports"),
        where("date", ">=", fromDate),
        where("date", "<=", toDate),
        limit(500)
      );
    }

    const snap = await getDocs(q);
    const reports = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    reports.sort((a, b) => {
      const dateCmp = (b.date || "").localeCompare(a.date || "");
      if (dateCmp !== 0) return dateCmp;
      return (a.userName || "").localeCompare(b.userName || "");
    });
    state.cache.teamReportsByRange.set(key, reports);
    return reports;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "reports");
  }
}

async function fetchAllUsers(forceRefresh = false) {
  if (!forceRefresh && state.cache.users !== null) {
    return state.cache.users;
  }
  try {
    const q = query(collection(db, "users"), limit(500));
    const snap = await getDocs(q);
    const users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    users.sort((a, b) => {
      const roleOrder = { super_admin: 0, admin: 1, user: 2 };
      const rDiff = (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9);
      if (rDiff !== 0) return rDiff;
      return (a.displayName || a.email || "").localeCompare(b.displayName || b.email || "");
    });
    state.cache.users = users;
    return users;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "users");
  }
}

function invalidateReportCachesForDate(date) {
  state.cache.myReports = null;
  for (const key of state.cache.teamReportsByRange.keys()) {
    const [from, to] = key.split("_");
    if (date >= from && date <= to) {
      state.cache.teamReportsByRange.delete(key);
    }
  }
}

// ============================================================================
// 11. REPORT EDITOR ("TODAY" VIEW)
// ============================================================================

function createEmptyDoneItem() {
  return { url: "", title: "", description: "" };
}

function createEmptyPlannedItem() {
  return { url: "", title: "", description: "", status: "", blockers: "", notes: "" };
}

function getEditorTargetUser() {
  if (state.editingTarget) {
    return state.editingTarget;
  }
  return {
    userId: state.authUser.uid,
    userEmail: state.userProfile.email,
    userName: state.userProfile.displayName || state.userProfile.email
  };
}

async function loadEditorForCurrentDate({ ignoreDraft = false } = {}) {
  const target = getEditorTargetUser();
  const date = state.editorDate;

  els.editorDateInput.value = date;
  els.editorDateDisplay.textContent = formatDateWithWeekday(date);

  if (state.editingTarget) {
    els.editingTeammateBanner.hidden = false;
    els.editingTeammateText.textContent =
      `Editing report for ${target.userName} (${formatDateDDMMYYYY(date)})`;
  } else {
    els.editingTeammateBanner.hidden = true;
  }

  // Check Firestore for existing report (use cache first for own reports)
  let savedReport = null;
  if (target.userId === state.authUser.uid && state.cache.myReports !== null) {
    savedReport = state.cache.myReports.find((r) => r.date === date) || null;
  } else {
    const reportId = `${target.userId}_${date}`;
    try {
      const snap = await getDoc(doc(db, "reports", reportId));
      if (snap.exists()) {
        savedReport = { id: snap.id, ...snap.data() };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `reports/${reportId}`);
    }
  }

  state.hasSavedReportForDate = Boolean(savedReport);
  state.existingReportCreatedAt = savedReport ? savedReport.createdAt : null;
  els.btnDeleteCurrentReport.hidden = !state.hasSavedReportForDate;

  // Check local draft
  const draft = !ignoreDraft ? loadDraftFromStorage(target.userId, date) : null;
  if (draft) {
    state.doneItems = draft.doneItems.map((item) => ({ ...createEmptyDoneItem(), ...item }));
    state.plannedItems = draft.plannedItems.map((item) => ({ ...createEmptyPlannedItem(), ...item }));
    state.draftRestored = true;
    els.draftRestoredBanner.hidden = false;
    els.editorSaveHint.textContent = "Unsaved local draft loaded.";
  } else if (savedReport) {
    state.doneItems = (savedReport.doneItems || []).map((item) => ({ ...createEmptyDoneItem(), ...item }));
    state.plannedItems = (savedReport.plannedItems || []).map((item) => ({ ...createEmptyPlannedItem(), ...item }));
    state.draftRestored = false;
    els.draftRestoredBanner.hidden = true;
    els.editorSaveHint.textContent = "Editing saved report.";
  } else {
    state.doneItems = [createEmptyDoneItem()];
    state.plannedItems = [createEmptyPlannedItem()];
    state.draftRestored = false;
    els.draftRestoredBanner.hidden = true;
    els.editorSaveHint.textContent = "Changes autosave locally while you type.";
  }

  renderEditorLists();
}

function renderEditorLists() {
  renderTaskList(els.doneList, state.doneItems, "done");
  renderTaskList(els.plannedList, state.plannedItems, "planned");
}

function renderTaskList(container, items, kind) {
  container.replaceChildren();

  if (items.length === 0) {
    const empty = createEl("div", {
      className: "empty-state empty-state-compact",
      text: "Nothing here yet — add your first task!"
    });
    container.appendChild(empty);
    return;
  }

  items.forEach((item, index) => {
    container.appendChild(createTaskEditorCard(item, index, kind));
  });
}

function createTaskEditorCard(item, index, kind) {
  const isPlanned = kind === "planned";
  const prefix = `${kind}-${index}`;
  const card = createEl("div", { className: "task-editor-item" });

  // Top row: Task number + live clickable title preview + Remove button
  const topRow = createEl("div", { className: "task-editor-top" });
  const indexRow = createEl("div", { className: "task-index-row" });
  const indexLabel = createEl("span", {
    className: "task-index-label",
    text: `Task ${index + 1}`
  });
  const livePreviewWrap = createEl("span");
  updateLivePreviewLink(livePreviewWrap, item.title, item.url);

  indexRow.append(indexLabel, livePreviewWrap);

  const removeBtn = createEl("button", {
    className: "btn btn-danger-soft btn-sm",
    text: "Remove",
    attrs: { type: "button", "aria-label": `Remove task ${index + 1}` }
  });
  removeBtn.addEventListener("click", () => {
    if (isPlanned) {
      state.plannedItems.splice(index, 1);
    } else {
      state.doneItems.splice(index, 1);
    }
    scheduleDraftSave();
    renderEditorLists();
  });

  topRow.append(indexRow, removeBtn);
  card.appendChild(topRow);

  // Row 1: Title (required) + Asana URL (optional)
  const grid2 = createEl("div", { className: "task-grid-2" });

  const titleField = createEl("div", { className: "field" });
  const titleLabel = createEl("label", {
    className: "field-label",
    attrs: { for: `${prefix}-title` }
  });
  titleLabel.append(
    document.createTextNode("Task title "),
    createEl("span", { className: "required-mark", text: "*" })
  );
  const titleInput = createEl("input", {
    className: "input",
    attrs: {
      id: `${prefix}-title`,
      type: "text",
      placeholder: "e.g., Fix checkout tax calculation",
      required: "required"
    }
  });
  titleInput.value = item.title || "";
  titleInput.addEventListener("input", (e) => {
    item.title = e.target.value;
    titleInput.classList.remove("input-error");
    updateLivePreviewLink(livePreviewWrap, item.title, item.url);
    scheduleDraftSave();
  });
  titleField.append(titleLabel, titleInput);

  const urlField = createEl("div", { className: "field" });
  const urlLabel = createEl("label", {
    className: "field-label",
    text: "Asana task URL (optional)",
    attrs: { for: `${prefix}-url` }
  });
  const urlInput = createEl("input", {
    className: "input",
    attrs: {
      id: `${prefix}-url`,
      type: "url",
      placeholder: "https://app.asana.com/0/..."
    }
  });
  urlInput.value = item.url || "";
  urlInput.addEventListener("input", (e) => {
    item.url = e.target.value;
    urlInput.classList.remove("input-error");
    updateLivePreviewLink(livePreviewWrap, item.title, item.url);
    scheduleDraftSave();
  });
  urlField.append(urlLabel, urlInput);

  grid2.append(titleField, urlField);
  card.appendChild(grid2);

  // Row 2: Description (optional, multi-line)
  const descField = createEl("div", { className: "field" });
  const descLabel = createEl("label", {
    className: "field-label",
    text: "Description (optional)",
    attrs: { for: `${prefix}-desc` }
  });
  const descInput = createEl("textarea", {
    className: "textarea",
    attrs: {
      id: `${prefix}-desc`,
      rows: "2",
      placeholder: "Optional details or context..."
    }
  });
  descInput.value = item.description || "";
  descInput.addEventListener("input", (e) => {
    item.description = e.target.value;
    scheduleDraftSave();
  });
  descField.append(descLabel, descInput);
  card.appendChild(descField);

  // Planned-only fields: Status, Blockers, Notes + Quick-Pick Chips
  if (isPlanned) {
    const grid3 = createEl("div", { className: "task-grid-3" });

    // Status dropdown
    const statusField = createEl("div", { className: "field" });
    const statusLabel = createEl("label", {
      className: "field-label",
      text: "Status",
      attrs: { for: `${prefix}-status` }
    });
    const statusSelect = createEl("select", {
      className: "select",
      attrs: { id: `${prefix}-status` }
    });
    for (const opt of TASK_CONFIG.STATUS_OPTIONS) {
      const optionEl = createEl("option", {
        text: opt.label,
        attrs: { value: opt.value }
      });
      statusSelect.appendChild(optionEl);
    }
    statusSelect.value = item.status || "";
    statusSelect.addEventListener("change", (e) => {
      item.status = e.target.value;
      scheduleDraftSave();
    });
    statusField.append(statusLabel, statusSelect);

    // Blockers input
    const blockersField = createEl("div", { className: "field" });
    const blockersLabel = createEl("label", {
      className: "field-label",
      text: "Blockers",
      attrs: { for: `${prefix}-blockers` }
    });
    const blockersInput = createEl("input", {
      className: "input",
      attrs: {
        id: `${prefix}-blockers`,
        type: "text",
        placeholder: "Leave empty if none"
      }
    });
    blockersInput.value = item.blockers || "";
    blockersInput.addEventListener("input", (e) => {
      item.blockers = e.target.value;
      scheduleDraftSave();
    });
    blockersField.append(blockersLabel, blockersInput);

    // Notes input + quick-pick chips
    const notesField = createEl("div", { className: "field" });
    const notesLabel = createEl("label", {
      className: "field-label",
      text: "Notes",
      attrs: { for: `${prefix}-notes` }
    });
    const notesInput = createEl("input", {
      className: "input",
      attrs: {
        id: `${prefix}-notes`,
        type: "text",
        placeholder: "Optional notes"
      }
    });
    notesInput.value = item.notes || "";
    notesInput.addEventListener("input", (e) => {
      item.notes = e.target.value;
      scheduleDraftSave();
    });

    const chipsWrap = createEl("div", { className: "note-chips" });
    for (const chipText of TASK_CONFIG.NOTE_CHIPS) {
      const chipBtn = createEl("button", {
        className: "chip-btn",
        text: chipText,
        attrs: { type: "button" }
      });
      chipBtn.addEventListener("click", () => {
        item.notes = chipText;
        notesInput.value = chipText;
        notesInput.focus();
        scheduleDraftSave();
      });
      chipsWrap.appendChild(chipBtn);
    }

    notesField.append(notesLabel, notesInput, chipsWrap);
    grid3.append(statusField, blockersField, notesField);
    card.appendChild(grid3);
  }

  return card;
}

function updateLivePreviewLink(container, title, url) {
  container.replaceChildren();
  const cleanTitle = String(title || "").trim();
  const safeUrl = sanitizeHttpUrl(url);
  if (cleanTitle && safeUrl) {
    const link = createEl("a", {
      className: "task-live-preview-link",
      text: cleanTitle,
      attrs: {
        href: safeUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        title: "Open task link in new tab"
      }
    });
    container.appendChild(link);
  }
}

function isBlankItem(item) {
  return (
    !String(item.title || "").trim() &&
    !String(item.url || "").trim() &&
    !String(item.description || "").trim() &&
    !String(item.status || "").trim() &&
    !String(item.blockers || "").trim() &&
    !String(item.notes || "").trim()
  );
}

function validateAndCleanItems() {
  const cleanDone = [];
  const cleanPlanned = [];

  for (let i = 0; i < state.doneItems.length; i++) {
    const item = state.doneItems[i];
    if (isBlankItem(item)) continue;

    const title = String(item.title || "").trim();
    if (!title) {
      const input = document.getElementById(`done-${i}-title`);
      if (input) {
        input.classList.add("input-error");
        input.focus();
      }
      throw new Error(`Work done Task ${i + 1} needs a task title.`);
    }

    const safeUrl = sanitizeHttpUrl(item.url);
    if (safeUrl === null) {
      const input = document.getElementById(`done-${i}-url`);
      if (input) {
        input.classList.add("input-error");
        input.focus();
      }
      throw new Error(`Work done Task ${i + 1} has an invalid URL. Use http:// or https://.`);
    }

    cleanDone.push({
      url: safeUrl,
      title,
      description: String(item.description || "").trim()
    });
  }

  for (let i = 0; i < state.plannedItems.length; i++) {
    const item = state.plannedItems[i];
    if (isBlankItem(item)) continue;

    const title = String(item.title || "").trim();
    if (!title) {
      const input = document.getElementById(`planned-${i}-title`);
      if (input) {
        input.classList.add("input-error");
        input.focus();
      }
      throw new Error(`Work planned Task ${i + 1} needs a task title.`);
    }

    const safeUrl = sanitizeHttpUrl(item.url);
    if (safeUrl === null) {
      const input = document.getElementById(`planned-${i}-url`);
      if (input) {
        input.classList.add("input-error");
        input.focus();
      }
      throw new Error(`Work planned Task ${i + 1} has an invalid URL. Use http:// or https://.`);
    }

    cleanPlanned.push({
      url: safeUrl,
      title,
      description: String(item.description || "").trim(),
      status: String(item.status || "").trim(),
      blockers: String(item.blockers || "").trim(),
      notes: String(item.notes || "").trim()
    });
  }

  if (cleanDone.length === 0 && cleanPlanned.length === 0) {
    throw new Error("Add at least one task before saving your report.");
  }

  return { cleanDone, cleanPlanned };
}

async function handleSaveReport(e) {
  e.preventDefault();

  let cleaned;
  try {
    cleaned = validateAndCleanItems();
  } catch (validationErr) {
    showToast(validationErr.message, "error");
    return;
  }

  const target = getEditorTargetUser();
  const date = state.editorDate;
  const reportId = `${target.userId}_${date}`;

  setButtonLoading(els.btnSaveReport, true, "Saving...", "Save report");

  const reportPath = `reports/${reportId}`;
  try {
    const reportRef = doc(db, "reports", reportId);
    const cleanUserName = (target.userName || target.userEmail).slice(0, 120);

    if (state.hasSavedReportForDate) {
      try {
        await updateDoc(reportRef, {
          userName: cleanUserName,
          doneItems: cleaned.cleanDone,
          plannedItems: cleaned.cleanPlanned,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, reportPath);
      }
    } else {
      try {
        await setDoc(reportRef, {
          userId: target.userId,
          userEmail: target.userEmail.toLowerCase(),
          userName: cleanUserName,
          date,
          doneItems: cleaned.cleanDone,
          plannedItems: cleaned.cleanPlanned,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, reportPath);
      }
    }

    clearDraftFromStorage(target.userId, date);
    state.draftRestored = false;
    els.draftRestoredBanner.hidden = true;
    state.hasSavedReportForDate = true;
    els.btnDeleteCurrentReport.hidden = false;

    // Update form lists to cleaned values
    state.doneItems = cleaned.cleanDone.length ? cleaned.cleanDone : [];
    state.plannedItems = cleaned.cleanPlanned.length ? cleaned.cleanPlanned : [];
    renderEditorLists();

    invalidateReportCachesForDate(date);
    els.editorSaveHint.textContent = `Saved for ${formatDateDDMMYYYY(date)}.`;

    // Celebratory micro-animation
    els.btnSaveReport.classList.remove("btn-celebrate");
    void els.btnSaveReport.offsetWidth;
    els.btnSaveReport.classList.add("btn-celebrate");

    showToast(`Report saved for ${formatDateDDMMYYYY(date)}!`, "success");
  } catch (err) {
    console.error("Save report failed:", err);
    showToast("Could not save report. Please check your connection and permissions.", "error");
  } finally {
    setButtonLoading(els.btnSaveReport, false, "Saving...", "Save report");
  }
}

async function handleFillFromYesterday() {
  const target = getEditorTargetUser();
  setButtonLoading(
    els.btnFillYesterday,
    true,
    "Looking up previous plan...",
    "Fill Work Done from yesterday's plan"
  );

  try {
    const reports = await fetchReportsForUser(target.userId);
    const previous = reports.find(
      (r) => r.date < state.editorDate && Array.isArray(r.plannedItems) && r.plannedItems.length > 0
    );

    if (!previous) {
      showToast(`No previous report with planned tasks found before ${formatDateDDMMYYYY(state.editorDate)}.`, "info");
      return;
    }

    const hasNonEmptyDone = state.doneItems.some((item) => !isBlankItem(item));
    if (hasNonEmptyDone) {
      const confirmed = await openConfirmModal({
        title: "Replace Work Done tasks?",
        message: `This will replace your current "Work done" tasks with ${previous.plannedItems.length} task(s) from ${formatDateDDMMYYYY(previous.date)}.`,
        confirmLabel: "Replace tasks",
        danger: false
      });
      if (!confirmed) return;
    }

    state.doneItems = previous.plannedItems.map((item) => ({
      url: sanitizeHttpUrl(item.url) || "",
      title: String(item.title || ""),
      description: String(item.description || "")
    }));

    renderEditorLists();
    scheduleDraftSave();
    showToast(
      `Filled ${state.doneItems.length} task(s) from ${formatDateDDMMYYYY(previous.date)}.`,
      "success"
    );
  } catch (err) {
    console.error("Error filling from yesterday:", err);
    showToast("Could not load your previous report.", "error");
  } finally {
    setButtonLoading(
      els.btnFillYesterday,
      false,
      "Looking up previous plan...",
      "Fill Work Done from yesterday's plan"
    );
  }
}

async function handleDeleteReport(reportId, dateLabel, userIdForDraft, dateForDraft) {
  const confirmed = await openConfirmModal({
    title: "Delete report?",
    message: `Are you sure you want to permanently delete the report for ${dateLabel}? This cannot be undone.`,
    confirmLabel: "Delete report",
    danger: true
  });
  if (!confirmed) return false;

  const reportPath = `reports/${reportId}`;
  try {
    try {
      await deleteDoc(doc(db, "reports", reportId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, reportPath);
    }
    clearDraftFromStorage(userIdForDraft, dateForDraft);
    invalidateReportCachesForDate(dateForDraft);
    showToast(`Report for ${dateLabel} deleted.`, "success");
    return true;
  } catch (err) {
    console.error("Delete report error:", err);
    showToast("Could not delete report. You may not have permission.", "error");
    return false;
  }
}

// ============================================================================
// 12. SHARED REPORT CARD RENDERER (MY REPORTS & TEAM)
// ============================================================================

function createReportCardElement(report, { showDeveloperName = false } = {}) {
  const card = createEl("article", { className: "report-card" });

  // Colored card header
  const header = createEl("div", { className: "report-card-header" });
  const meta = createEl("div", { className: "report-card-meta" });

  const titleText = showDeveloperName
    ? `${report.userName || report.userEmail} — ${formatDateWithWeekday(report.date)}`
    : formatDateWithWeekday(report.date);

  const title = createEl("h3", {
    className: "report-card-title tabular-nums",
    text: titleText
  });
  meta.appendChild(title);

  if (showDeveloperName && report.userEmail) {
    meta.appendChild(
      createEl("div", { className: "report-card-sub", text: report.userEmail })
    );
  }

  const actions = createEl("div", { className: "report-card-actions" });
  const canEditOrDelete = isSuperAdmin() || report.userId === state.authUser.uid;

  if (canEditOrDelete) {
    const editBtn = createEl("button", {
      className: "btn btn-secondary btn-sm",
      text: "Edit",
      attrs: { type: "button" }
    });
    editBtn.addEventListener("click", async () => {
      state.editorDate = report.date;
      if (report.userId !== state.authUser.uid) {
        state.editingTarget = {
          userId: report.userId,
          userEmail: report.userEmail,
          userName: report.userName || report.userEmail
        };
      } else {
        state.editingTarget = null;
      }
      await loadEditorForCurrentDate();
      await navigateTo("today");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    const deleteBtn = createEl("button", {
      className: "btn btn-danger-soft btn-sm",
      text: "Delete",
      attrs: { type: "button" }
    });
    deleteBtn.addEventListener("click", async () => {
      const label = showDeveloperName
        ? `${report.userName || report.userEmail} (${formatDateDDMMYYYY(report.date)})`
        : formatDateDDMMYYYY(report.date);
      const ok = await handleDeleteReport(report.id, label, report.userId, report.date);
      if (ok) {
        if (state.currentView === "history") await loadMyReportsView();
        if (state.currentView === "team") await loadTeamView();
      }
    });

    actions.append(editBtn, deleteBtn);
  }

  header.append(meta, actions);
  card.appendChild(header);

  // Body with two distinct tinted sections
  const body = createEl("div", { className: "report-card-body" });

  // Section A: Work done on previous day
  const doneBox = createEl("div", { className: "report-section-box report-section-box--done" });
  doneBox.appendChild(
    createEl("h4", {
      className: "report-section-heading",
      text: "Work done on previous day"
    })
  );
  doneBox.appendChild(createReportTaskList(report.doneItems || [], false));

  // Section B: Work planned for today
  const plannedBox = createEl("div", { className: "report-section-box report-section-box--planned" });
  plannedBox.appendChild(
    createEl("h4", {
      className: "report-section-heading",
      text: "Work planned for today"
    })
  );
  plannedBox.appendChild(createReportTaskList(report.plannedItems || [], true));

  body.append(doneBox, plannedBox);
  card.appendChild(body);

  return card;
}

function createReportTaskList(items, isPlanned) {
  if (!items.length) {
    return createEl("p", {
      className: "field-hint",
      text: "No tasks recorded in this section."
    });
  }

  const ul = createEl("ul", { className: "report-task-list" });

  for (const item of items) {
    const li = createEl("li", { className: "report-task-item" });

    const titleRow = createEl("div", { className: "report-task-title-row" });
    titleRow.appendChild(createTaskTitleNode(item.title || "Untitled task", item.url));

    if (isPlanned && item.status) {
      titleRow.appendChild(
        createEl("span", {
          className: getStatusPillClass(item.status),
          text: item.status
        })
      );
    }

    li.appendChild(titleRow);

    if (item.description) {
      li.appendChild(
        createEl("p", {
          className: "report-task-desc",
          text: item.description
        })
      );
    }

    if (isPlanned && (item.blockers || item.notes)) {
      const badgesRow = createEl("div", { className: "task-badges-row" });
      if (item.blockers) {
        badgesRow.appendChild(
          createEl("span", {
            className: "pill pill-blocker",
            text: `Blocker: ${item.blockers}`
          })
        );
      }
      if (item.notes) {
        badgesRow.appendChild(
          createEl("span", {
            className: "pill pill-note",
            text: item.notes
          })
        );
      }
      li.appendChild(badgesRow);
    }

    ul.appendChild(li);
  }

  return ul;
}

// ============================================================================
// 13. MY REPORTS VIEW
// ============================================================================

async function loadMyReportsView(forceRefresh = false) {
  els.historyList.replaceChildren(
    createEl("div", { className: "surface-card", text: "Loading your reports..." })
  );

  try {
    const allReports = await fetchMyReports(forceRefresh);
    renderMyReportsList(allReports);
  } catch (err) {
    console.error("Failed to fetch my reports:", err);
    els.historyList.replaceChildren(
      createEl("div", {
        className: "empty-state",
        text: "Could not load your reports. Please try refreshing."
      })
    );
  }
}

function renderMyReportsList(allReports) {
  const from = els.historyFrom.value;
  const to = els.historyTo.value;

  const filtered = allReports.filter((r) => {
    if (from && r.date < from) return false;
    if (to && r.date > to) return false;
    return true;
  });

  els.historyList.replaceChildren();

  if (filtered.length === 0) {
    const empty = createEl("div", { className: "empty-state" });
    empty.append(
      createEl("div", { className: "empty-state-title", text: "No reports found" }),
      createEl("p", {
        text: allReports.length === 0
          ? "You haven't submitted a daily report yet. Head to Today to write your first one!"
          : "No reports match the selected date range."
      })
    );
    if (allReports.length === 0) {
      const goBtn = createEl("button", {
        className: "btn btn-primary btn-sm",
        text: "Write today's report",
        attrs: { type: "button" }
      });
      goBtn.addEventListener("click", () => navigateTo("today"));
      empty.appendChild(goBtn);
    }
    els.historyList.appendChild(empty);
    return;
  }

  for (const report of filtered) {
    els.historyList.appendChild(createReportCardElement(report, { showDeveloperName: false }));
  }
}

// ============================================================================
// 14. TEAM VIEW (ADMIN & SUPER ADMIN)
// ============================================================================

async function loadTeamView(forceRefresh = false) {
  if (!isStaffAdmin()) return;

  const from = els.teamFrom.value || getTodayYYYYMMDD();
  const to = els.teamTo.value || from;
  if (from > to) {
    showToast('"From date" must be on or before "To date".', "error");
    return;
  }

  els.teamList.replaceChildren(
    createEl("div", { className: "surface-card", text: "Loading team reports..." })
  );

  try {
    const [reports, users] = await Promise.all([
      fetchTeamReportsRange(from, to, forceRefresh),
      fetchAllUsers(forceRefresh)
    ]);

    populateDeveloperSelect(els.teamDevFilter, users, "all", "All developers");
    renderTeamReportsList(reports);
  } catch (err) {
    console.error("Failed to fetch team reports:", err);
    els.teamList.replaceChildren(
      createEl("div", {
        className: "empty-state",
        text: "Could not load team reports. Please check your connection and permissions."
      })
    );
  }
}

function populateDeveloperSelect(selectEl, users, defaultVal, allLabel) {
  const prevValue = selectEl.value;
  selectEl.replaceChildren();

  if (allLabel) {
    selectEl.appendChild(createEl("option", { text: allLabel, attrs: { value: defaultVal } }));
  }

  for (const u of users) {
    const label = u.displayName ? `${u.displayName} (${u.email})` : u.email;
    selectEl.appendChild(
      createEl("option", { text: label, attrs: { value: u.email } })
    );
  }

  if (Array.from(selectEl.options).some((o) => o.value === prevValue)) {
    selectEl.value = prevValue;
  }
}

function renderTeamReportsList(reports) {
  const selectedEmail = els.teamDevFilter.value;
  const search = els.teamSearch.value.trim().toLowerCase();

  const filtered = reports.filter((r) => {
    if (selectedEmail !== "all" && (r.userEmail || "").toLowerCase() !== selectedEmail) {
      return false;
    }
    if (search) {
      const haystack = [
        r.userName,
        r.userEmail,
        ...(r.doneItems || []).flatMap((i) => [i.title, i.description]),
        ...(r.plannedItems || []).flatMap((i) => [i.title, i.description, i.status, i.blockers, i.notes])
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  const uniqueDevs = new Set(filtered.map((r) => r.userEmail || r.userId)).size;
  els.teamCountSummary.textContent =
    `Showing ${filtered.length} report(s) across ${uniqueDevs} developer(s) (${formatDateDDMMYYYY(els.teamFrom.value)} to ${formatDateDDMMYYYY(els.teamTo.value)})`;

  els.teamList.replaceChildren();

  if (filtered.length === 0) {
    const empty = createEl("div", { className: "empty-state" });
    empty.append(
      createEl("div", { className: "empty-state-title", text: "No team reports match these filters" }),
      createEl("p", { text: "Try widening the date range or clearing the search box." })
    );
    els.teamList.appendChild(empty);
    return;
  }

  for (const report of filtered) {
    els.teamList.appendChild(createReportCardElement(report, { showDeveloperName: true }));
  }
}

// ============================================================================
// 15. PEOPLE VIEW / ALLOWLIST MANAGEMENT (ADMIN & SUPER ADMIN)
// ============================================================================

async function loadPeopleView(forceRefresh = false) {
  if (!isStaffAdmin()) return;

  populateAddPersonRoleDropdown();
  els.peopleList.replaceChildren(
    createEl("div", { className: "surface-card", text: "Loading team directory..." })
  );

  try {
    const users = await fetchAllUsers(forceRefresh);
    renderPeopleList(users);
  } catch (err) {
    console.error("Failed to load users:", err);
    els.peopleList.replaceChildren(
      createEl("div", {
        className: "empty-state",
        text: "Could not load team directory."
      })
    );
  }
}

function populateAddPersonRoleDropdown() {
  els.personRoleSelect.replaceChildren();
  els.personRoleSelect.appendChild(
    createEl("option", { text: "Developer (Standard User)", attrs: { value: "user" } })
  );
  if (isSuperAdmin()) {
    els.personRoleSelect.appendChild(
      createEl("option", { text: "Admin", attrs: { value: "admin" } })
    );
    els.personRoleSelect.appendChild(
      createEl("option", { text: "Super Admin", attrs: { value: "super_admin" } })
    );
  }
}

function renderPeopleList(users) {
  els.peopleList.replaceChildren();

  if (users.length === 0) {
    els.peopleList.appendChild(
      createEl("div", { className: "empty-state", text: "No team members yet." })
    );
    return;
  }

  const activeSuperAdmins = users.filter((u) => u.role === "super_admin" && u.active).length;
  const callerEmail = state.userProfile.email.toLowerCase();

  for (const person of users) {
    const isSelf = person.email === callerEmail;
    const isLastSuperAdmin = person.role === "super_admin" && person.active && activeSuperAdmins <= 1;
    const canManagePerson = isSuperAdmin() || person.role === "user";

    const card = createEl("div", {
      className: `person-card ${person.active ? "" : "person-card--inactive"}`.trim()
    });

    const info = createEl("div", { className: "person-info" });
    const nameRow = createEl("div", { className: "person-name-row" });

    nameRow.appendChild(
      createEl("span", {
        className: "person-name",
        text: person.displayName || person.email.split("@")[0]
      })
    );

    const rolePillClass =
      person.role === "super_admin"
        ? "pill pill-note"
        : person.role === "admin"
        ? "pill pill-preview"
        : "pill pill-done";
    nameRow.appendChild(
      createEl("span", {
        className: rolePillClass,
        text: ROLE_LABELS[person.role] || person.role
      })
    );

    if (!person.active) {
      nameRow.appendChild(
        createEl("span", { className: "pill pill-inactive", text: "Inactive" })
      );
    }

    if (isSelf) {
      nameRow.appendChild(
        createEl("span", { className: "pill pill-progress", text: "You" })
      );
    }

    info.append(
      nameRow,
      createEl("div", { className: "person-email", text: person.email })
    );

    const actions = createEl("div", { className: "person-actions" });

    if (canManagePerson) {
      // Role selector (Super Admin only, and never on self or last super_admin)
      if (isSuperAdmin() && !isSelf && !isLastSuperAdmin) {
        const roleSelect = createEl("select", {
          className: "select",
          attrs: { "aria-label": `Change role for ${person.email}` }
        });
        for (const [val, label] of Object.entries(ROLE_LABELS)) {
          roleSelect.appendChild(createEl("option", { text: label, attrs: { value: val } }));
        }
        roleSelect.value = person.role;
        roleSelect.addEventListener("change", async () => {
          await handleChangeUserRole(person, roleSelect.value);
        });
        actions.appendChild(roleSelect);
      }

      // Deactivate / Reactivate button (not on self or last super_admin)
      if (!isSelf && !isLastSuperAdmin) {
        const toggleBtn = createEl("button", {
          className: "btn btn-soft btn-sm",
          text: person.active ? "Deactivate" : "Reactivate",
          attrs: { type: "button" }
        });
        toggleBtn.addEventListener("click", () => handleToggleUserActive(person));
        actions.appendChild(toggleBtn);
      }

      // Remove button (not on self or last super_admin)
      if (!isSelf && !isLastSuperAdmin) {
        const removeBtn = createEl("button", {
          className: "btn btn-danger-soft btn-sm",
          text: "Remove",
          attrs: { type: "button" }
        });
        removeBtn.addEventListener("click", () => handleRemoveUser(person));
        actions.appendChild(removeBtn);
      }
    }

    card.append(info, actions);
    els.peopleList.appendChild(card);
  }
}

async function handleAddPerson(e) {
  e.preventDefault();
  const email = els.personEmailInput.value.trim().toLowerCase();
  const displayName = els.personNameInput.value.trim();
  const role = isSuperAdmin() ? els.personRoleSelect.value : "user";

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showToast("Please enter a valid Google email address.", "error");
    els.personEmailInput.focus();
    return;
  }

  setButtonLoading(els.btnAddPerson, true, "Adding...", "Add to allowlist");

  const userPath = `users/${email}`;
  try {
    const userRef = doc(db, "users", email);
    let existing;
    try {
      existing = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }
    if (existing.exists()) {
      showToast(`${email} is already in the allowlist.`, "error");
      return;
    }

    try {
      await setDoc(userRef, {
        email,
        displayName: (displayName || "").slice(0, 120),
        role,
        active: true,
        createdAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    els.personEmailInput.value = "";
    els.personNameInput.value = "";
    state.cache.users = null;
    await loadPeopleView(true);
    showToast(`Added ${email} as ${ROLE_LABELS[role]}.`, "success");
  } catch (err) {
    console.error("Add person error:", err);
    showToast("Could not add person. Check your permissions.", "error");
  } finally {
    setButtonLoading(els.btnAddPerson, false, "Adding...", "Add to allowlist");
  }
}

async function handleChangeUserRole(person, newRole) {
  const userPath = `users/${person.email}`;
  try {
    try {
      await updateDoc(doc(db, "users", person.email), { role: newRole });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
    state.cache.users = null;
    await loadPeopleView(true);
    showToast(`Updated ${person.email} to ${ROLE_LABELS[newRole]}.`, "success");
  } catch (err) {
    console.error("Role update failed:", err);
    showToast("Could not update role.", "error");
    await loadPeopleView(true);
  }
}

async function handleToggleUserActive(person) {
  const nextActive = !person.active;
  const actionWord = nextActive ? "Reactivate" : "Deactivate";
  const confirmed = await openConfirmModal({
    title: `${actionWord} ${person.email}?`,
    message: nextActive
      ? "They will be able to sign in and submit daily reports again."
      : "They will be blocked from signing in or reading/writing reports, while keeping their past reports intact.",
    confirmLabel: actionWord,
    danger: !nextActive
  });
  if (!confirmed) return;

  const userPath = `users/${person.email}`;
  try {
    try {
      await updateDoc(doc(db, "users", person.email), { active: nextActive });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
    state.cache.users = null;
    await loadPeopleView(true);
    showToast(`${person.email} ${nextActive ? "reactivated" : "deactivated"}.`, "success");
  } catch (err) {
    console.error("Toggle active failed:", err);
    showToast("Could not update user status.", "error");
  }
}

async function handleRemoveUser(person) {
  const confirmed = await openConfirmModal({
    title: `Remove ${person.email}?`,
    message: "This removes them from the allowlist immediately. (Their previously submitted reports remain stored.)",
    confirmLabel: "Remove user",
    danger: true
  });
  if (!confirmed) return;

  const userPath = `users/${person.email}`;
  try {
    try {
      await deleteDoc(doc(db, "users", person.email));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, userPath);
    }
    state.cache.users = null;
    await loadPeopleView(true);
    showToast(`Removed ${person.email} from the allowlist.`, "success");
  } catch (err) {
    console.error("Remove user failed:", err);
    showToast("Could not remove user.", "error");
  }
}

// ============================================================================
// 16. EXPORT VIEW & FORMATTERS
// ============================================================================

async function initAndRenderExportView() {
  const admin = isStaffAdmin();
  els.exportPeopleScopeWrap.hidden = !admin;

  if (!admin) {
    state.exportPeopleMode = "single";
    els.exportDevSelectWrap.hidden = true;
  } else {
    els.exportDevSelectWrap.hidden = state.exportPeopleMode !== "single";
    try {
      const users = await fetchAllUsers(false);
      populateDeveloperSelect(els.exportDevSelect, users, "", null);
    } catch {
      // Non-blocking
    }
  }

  updateExportSingleDateHint();
  await renderExportPreview();
}

function updateExportSingleDateHint() {
  els.exportSingleDateDdmm.textContent = els.exportSingleDate.value
    ? `Format: ${formatDateDDMMYYYY(els.exportSingleDate.value)}`
    : "";
}

async function renderExportPreview() {
  const fromDate =
    state.exportTimeMode === "single"
      ? els.exportSingleDate.value
      : els.exportFromDate.value;
  const toDate =
    state.exportTimeMode === "single"
      ? els.exportSingleDate.value
      : els.exportToDate.value;

  if (!fromDate || !toDate) {
    els.exportPreviewMeta.textContent = "Select a valid date.";
    els.exportPreviewBox.replaceChildren();
    return;
  }

  if (fromDate > toDate) {
    els.exportPreviewMeta.textContent = '"From" date must be on or before "To" date.';
    els.exportPreviewBox.replaceChildren();
    return;
  }

  els.exportPreviewMeta.textContent = "Generating preview...";

  try {
    let reports;
    if (isStaffAdmin()) {
      reports = await fetchTeamReportsRange(fromDate, toDate, false);
      if (state.exportPeopleMode === "single" && els.exportDevSelect.value) {
        const targetEmail = els.exportDevSelect.value.toLowerCase();
        reports = reports.filter((r) => (r.userEmail || "").toLowerCase() === targetEmail);
      }
    } else {
      const ownReports = await fetchMyReports(false);
      reports = ownReports.filter((r) => r.date >= fromDate && r.date <= toDate);
    }

    // Sort oldest date first, then alphabetically by developer name
    const sorted = [...reports].sort((a, b) => {
      const dateCmp = (a.date || "").localeCompare(b.date || "");
      if (dateCmp !== 0) return dateCmp;
      return (a.userName || a.userEmail || "").localeCompare(b.userName || b.userEmail || "");
    });

    const includeDescriptions = els.exportIncludeDesc.checked;
    const plainText = formatReportsAsText(sorted, {
      markdown: state.exportFormat === "markdown",
      includeDescriptions
    });
    const richContainer = buildRichExportDom(sorted, { includeDescriptions });

    state.exportLastOutput = {
      plain: plainText,
      richContainer
    };

    els.exportPreviewMeta.textContent =
      sorted.length === 0
        ? "0 reports in this selection."
        : `${sorted.length} report(s) · ${formatDateDDMMYYYY(fromDate)}${fromDate !== toDate ? ` to ${formatDateDDMMYYYY(toDate)}` : ""}`;

    els.exportPreviewBox.replaceChildren();

    if (sorted.length === 0) {
      els.exportPreviewBox.appendChild(
        createEl("div", {
          className: "empty-state empty-state-compact",
          text: "No reports found for this date and developer filter."
        })
      );
      return;
    }

    if (state.exportFormat === "rich") {
      els.exportPreviewBox.appendChild(richContainer.cloneNode(true));
    } else {
      const pre = createEl("pre", { className: "export-pre", text: plainText });
      els.exportPreviewBox.appendChild(pre);
    }
  } catch (err) {
    console.error("Export preview failed:", err);
    els.exportPreviewMeta.textContent = "Failed to load reports for export.";
  }
}

function buildPlannedMetaParts(item) {
  const parts = [];
  if (item.status) parts.push(`Status: ${item.status}`);
  if (item.blockers) parts.push(`Blockers: ${item.blockers}`);
  if (item.notes) parts.push(`Notes: ${item.notes}`);
  return parts;
}

function formatReportsAsText(reports, { markdown, includeDescriptions }) {
  const blocks = [];

  for (const r of reports) {
    const lines = [];
    const devName = r.userName || r.userEmail || "Developer";
    lines.push(`DAILY REPORT - ${formatDateDDMMYYYY(r.date)} - ${devName}`);
    lines.push("");

    lines.push("WORK DONE ON PREVIOUS DAY");
    const doneItems = r.doneItems || [];
    if (doneItems.length === 0) {
      lines.push("- (none)");
    } else {
      for (const item of doneItems) {
        const safeUrl = sanitizeHttpUrl(item.url);
        const title = item.title || "Untitled";
        if (safeUrl) {
          lines.push(markdown ? `- [${title}](${safeUrl})` : `- ${title} - ${safeUrl}`);
        } else {
          lines.push(`- ${title}`);
        }
        if (includeDescriptions && item.description) {
          for (const dLine of item.description.split(/\r?\n/)) {
            lines.push(`  ${dLine}`);
          }
        }
      }
    }

    lines.push("");
    lines.push("WORK PLANNED FOR TODAY");
    const plannedItems = r.plannedItems || [];
    if (plannedItems.length === 0) {
      lines.push("- (none)");
    } else {
      for (const item of plannedItems) {
        const safeUrl = sanitizeHttpUrl(item.url);
        const title = item.title || "Untitled";
        if (safeUrl) {
          lines.push(markdown ? `- [${title}](${safeUrl})` : `- ${title} - ${safeUrl}`);
        } else {
          lines.push(`- ${title}`);
        }
        const metaParts = buildPlannedMetaParts(item);
        if (metaParts.length > 0) {
          lines.push(`  ${metaParts.join(" | ")}`);
        }
        if (includeDescriptions && item.description) {
          for (const dLine of item.description.split(/\r?\n/)) {
            lines.push(`  ${dLine}`);
          }
        }
      }
    }

    blocks.push(lines.join("\n"));
  }

  return blocks.join("\n\n----------------------------------------\n\n");
}

/**
 * Builds a safe DOM tree for Rich Text preview & HTML clipboard export.
 * Every text node is assigned with .textContent and URLs are validated.
 */
function buildRichExportDom(reports, { includeDescriptions }) {
  const root = createEl("div", { className: "export-rich-preview" });

  reports.forEach((r, idx) => {
    if (idx > 0) {
      root.appendChild(document.createElement("hr"));
    }

    const devName = r.userName || r.userEmail || "Developer";
    root.appendChild(
      createEl("h3", {
        text: `DAILY REPORT - ${formatDateDDMMYYYY(r.date)} - ${devName}`
      })
    );

    // Work done
    root.appendChild(createEl("h4", { text: "WORK DONE ON PREVIOUS DAY" }));
    const doneUl = createEl("ul");
    const doneItems = r.doneItems || [];
    if (doneItems.length === 0) {
      doneUl.appendChild(createEl("li", { text: "(none)" }));
    } else {
      for (const item of doneItems) {
        const li = createEl("li");
        li.appendChild(createTaskTitleNode(item.title || "Untitled", item.url));
        if (includeDescriptions && item.description) {
          const descDiv = createEl("div", {
            className: "export-rich-meta",
            text: item.description
          });
          li.appendChild(descDiv);
        }
        doneUl.appendChild(li);
      }
    }
    root.appendChild(doneUl);

    // Work planned
    root.appendChild(createEl("h4", { text: "WORK PLANNED FOR TODAY" }));
    const plannedUl = createEl("ul");
    const plannedItems = r.plannedItems || [];
    if (plannedItems.length === 0) {
      plannedUl.appendChild(createEl("li", { text: "(none)" }));
    } else {
      for (const item of plannedItems) {
        const li = createEl("li");
        li.appendChild(createTaskTitleNode(item.title || "Untitled", item.url));
        const metaParts = buildPlannedMetaParts(item);
        if (metaParts.length > 0) {
          li.appendChild(
            createEl("div", {
              className: "export-rich-meta",
              text: metaParts.join(" | ")
            })
          );
        }
        if (includeDescriptions && item.description) {
          li.appendChild(
            createEl("div", {
              className: "export-rich-meta",
              text: item.description
            })
          );
        }
        plannedUl.appendChild(li);
      }
    }
    root.appendChild(plannedUl);
  });

  return root;
}

async function handleCopyExport() {
  const { plain, richContainer } = state.exportLastOutput;
  if (!plain) {
    showToast("Nothing to copy yet.", "info");
    return;
  }

  try {
    if (state.exportFormat === "rich" && richContainer) {
      const htmlString = richContainer.innerHTML;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const item = new ClipboardItem({
          "text/html": new Blob([htmlString], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" })
        });
        await navigator.clipboard.write([item]);
        showToast("Rich text copied! Paste into Docs, Sheets, Slack, or email.", "success");
        return;
      }

      // Safe fallback for older browsers without ClipboardItem
      const selection = window.getSelection();
      const range = document.createRange();
      const tempHost = document.createElement("div");
      tempHost.style.position = "fixed";
      tempHost.style.left = "-9999px";
      tempHost.appendChild(richContainer.cloneNode(true));
      document.body.appendChild(tempHost);
      range.selectNodeContents(tempHost);
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand("copy");
      selection.removeAllRanges();
      tempHost.remove();
      showToast("Rich text copied to clipboard!", "success");
      return;
    }

    await navigator.clipboard.writeText(plain);
    showToast("Copied to clipboard!", "success");
  } catch (err) {
    console.error("Clipboard copy failed:", err);
    showToast("Clipboard permission denied. Please copy directly from the preview box.", "error");
  }
}

function handleDownloadTxt() {
  const { plain } = state.exportLastOutput;
  if (!plain) {
    showToast("Nothing to download yet.", "info");
    return;
  }

  const dateTag =
    state.exportTimeMode === "single"
      ? formatDateDDMMYYYY(els.exportSingleDate.value)
      : `${formatDateDDMMYYYY(els.exportFromDate.value)}_to_${formatDateDDMMYYYY(els.exportToDate.value)}`;

  const blob = new Blob([plain], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `daily-reports-${dateTag}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Downloaded .txt file!", "success");
}

// ============================================================================
// 17. EVENT LISTENERS & APP BOOTSTRAP
// ============================================================================

function bindEventListeners() {
  // Confirm Modal
  els.confirmModalCancel.addEventListener("click", () => closeConfirmModal(false));
  els.confirmModalOk.addEventListener("click", () => closeConfirmModal(true));
  els.confirmModal.addEventListener("click", (e) => {
    if (e.target === els.confirmModal) closeConfirmModal(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.confirmModal.hidden) {
      closeConfirmModal(false);
    }
  });

  // Google Sign-In & Sign-Out
  els.btnGoogleSignin.addEventListener("click", async () => {
    els.loginError.hidden = true;
    if (!firebaseReady || !auth) {
      els.loginError.textContent =
        "Please configure firebase-config.js before signing in.";
      els.loginError.hidden = false;
      return;
    }

    setButtonLoading(els.btnGoogleSignin, true, "Signing in...", "Continue with Google");
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      console.error("Google sign-in error:", err);
      const code = err?.code || "";
      if (code === "auth/unauthorized-domain") {
        els.loginError.textContent =
          "This domain is not authorized in Firebase Auth yet. Add it under Firebase Console > Authentication > Settings > Authorized domains.";
      } else if (code !== "auth/popup-closed-by-user") {
        els.loginError.textContent = "Sign-in failed. Please try again.";
      }
      if (els.loginError.textContent) {
        els.loginError.hidden = false;
      }
    } finally {
      // Restore Google icon + label
      els.btnGoogleSignin.disabled = false;
      const span = els.btnGoogleSignin.querySelector("span");
      if (span) span.textContent = "Continue with Google";
    }
  });

  const performSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
  };
  els.btnSignout.addEventListener("click", performSignOut);
  els.btnNoAccessSignout.addEventListener("click", performSignOut);

  // Navigation
  document.querySelectorAll(".nav-link[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.nav));
  });
  els.brandHomeLink.addEventListener("click", (e) => {
    e.preventDefault();
    navigateTo("today");
  });
  els.btnMobileMenu.addEventListener("click", () => {
    const open = els.mobileNav.classList.toggle("is-open");
    els.btnMobileMenu.setAttribute("aria-expanded", String(open));
  });
  window.addEventListener("hashchange", () => {
    if (state.userProfile) {
      navigateTo(getViewFromHash(), false);
    }
  });

  // Today / Editor
  els.editorDateInput.addEventListener("change", async () => {
    if (!els.editorDateInput.value) return;
    state.editorDate = els.editorDateInput.value;
    await loadEditorForCurrentDate();
  });

  els.btnCancelTeammateEdit.addEventListener("click", async () => {
    state.editingTarget = null;
    state.editorDate = getTodayYYYYMMDD();
    await loadEditorForCurrentDate();
  });

  els.btnDiscardDraft.addEventListener("click", async () => {
    const target = getEditorTargetUser();
    clearDraftFromStorage(target.userId, state.editorDate);
    await loadEditorForCurrentDate({ ignoreDraft: true });
    showToast("Local draft discarded.", "info");
  });

  els.btnAddDone.addEventListener("click", () => {
    state.doneItems.push(createEmptyDoneItem());
    renderEditorLists();
    scheduleDraftSave();
    const lastTitle = document.getElementById(`done-${state.doneItems.length - 1}-title`);
    if (lastTitle) lastTitle.focus();
  });

  els.btnAddPlanned.addEventListener("click", () => {
    state.plannedItems.push(createEmptyPlannedItem());
    renderEditorLists();
    scheduleDraftSave();
    const lastTitle = document.getElementById(`planned-${state.plannedItems.length - 1}-title`);
    if (lastTitle) lastTitle.focus();
  });

  els.btnFillYesterday.addEventListener("click", handleFillFromYesterday);
  els.reportForm.addEventListener("submit", handleSaveReport);

  els.btnDeleteCurrentReport.addEventListener("click", async () => {
    const target = getEditorTargetUser();
    const reportId = `${target.userId}_${state.editorDate}`;
    const ok = await handleDeleteReport(
      reportId,
      formatDateDDMMYYYY(state.editorDate),
      target.userId,
      state.editorDate
    );
    if (ok) {
      await loadEditorForCurrentDate({ ignoreDraft: true });
    }
  });

  // My Reports
  els.historyFrom.addEventListener("change", () => {
    if (state.cache.myReports) renderMyReportsList(state.cache.myReports);
  });
  els.historyTo.addEventListener("change", () => {
    if (state.cache.myReports) renderMyReportsList(state.cache.myReports);
  });
  els.btnHistoryClear.addEventListener("click", () => {
    els.historyFrom.value = "";
    els.historyTo.value = "";
    if (state.cache.myReports) renderMyReportsList(state.cache.myReports);
  });
  els.btnHistoryRefresh.addEventListener("click", () => loadMyReportsView(true));

  // Team
  els.teamFrom.addEventListener("change", () => loadTeamView(false));
  els.teamTo.addEventListener("change", () => loadTeamView(false));
  els.teamDevFilter.addEventListener("change", () => {
    const key = `${els.teamFrom.value}_${els.teamTo.value}`;
    const cached = state.cache.teamReportsByRange.get(key);
    if (cached) renderTeamReportsList(cached);
  });
  els.teamSearch.addEventListener("input", () => {
    const key = `${els.teamFrom.value}_${els.teamTo.value}`;
    const cached = state.cache.teamReportsByRange.get(key);
    if (cached) renderTeamReportsList(cached);
  });
  els.btnTeamToday.addEventListener("click", () => {
    const today = getTodayYYYYMMDD();
    els.teamFrom.value = today;
    els.teamTo.value = today;
    loadTeamView(false);
  });
  els.btnTeamWeek.addEventListener("click", () => {
    els.teamFrom.value = getOffsetYYYYMMDD(-6);
    els.teamTo.value = getTodayYYYYMMDD();
    loadTeamView(false);
  });
  els.btnTeamRefresh.addEventListener("click", () => loadTeamView(true));

  // People
  els.addPersonForm.addEventListener("submit", handleAddPerson);
  els.btnPeopleRefresh.addEventListener("click", () => loadPeopleView(true));

  // Export
  document.querySelectorAll("[data-export-time]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.exportTimeMode = btn.dataset.exportTime;
      document.querySelectorAll("[data-export-time]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      els.exportSingleDateWrap.hidden = state.exportTimeMode !== "single";
      els.exportRangeWrap.hidden = state.exportTimeMode !== "range";
      renderExportPreview();
    });
  });

  document.querySelectorAll("[data-export-people]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.exportPeopleMode = btn.dataset.exportPeople;
      document.querySelectorAll("[data-export-people]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      els.exportDevSelectWrap.hidden = state.exportPeopleMode !== "single";
      renderExportPreview();
    });
  });

  document.querySelectorAll("[data-export-format]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.exportFormat = btn.dataset.exportFormat;
      document.querySelectorAll("[data-export-format]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderExportPreview();
    });
  });

  els.exportSingleDate.addEventListener("change", () => {
    updateExportSingleDateHint();
    renderExportPreview();
  });
  els.exportFromDate.addEventListener("change", renderExportPreview);
  els.exportToDate.addEventListener("change", renderExportPreview);
  els.exportDevSelect.addEventListener("change", renderExportPreview);
  els.exportIncludeDesc.addEventListener("change", renderExportPreview);
  els.btnExportGenerate.addEventListener("click", renderExportPreview);
  els.btnExportCopy.addEventListener("click", handleCopyExport);
  els.btnExportDownload.addEventListener("click", handleDownloadTxt);
}

// ============================================================================
// 18. INITIALIZE APPLICATION
// ============================================================================

async function init() {
  initThemeToggles();
  bindEventListeners();

  const resolvedConfig = await loadFirebaseConfig();
  firebaseReady = isFirebaseConfigured(resolvedConfig);

  if (!firebaseReady) {
    els.firebaseSetupWarning.hidden = false;
    showScreen("login");
    return;
  }

  const app = initializeApp(resolvedConfig);
  auth = getAuth(app);
  db = resolvedConfig.firestoreDatabaseId
    ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
    : getFirestore(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  testConnection();

  onAuthStateChanged(auth, (user) => {
    if (!user) {
      state.authUser = null;
      state.userProfile = null;
      clearAllCaches();
      showScreen("login");
      return;
    }
    handleSignedInUser(user);
  });
}

init();
