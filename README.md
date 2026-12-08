# Daily Reports

A lightweight, warm, mobile-friendly daily standup & task reporting web app built with **vanilla HTML, CSS, and JavaScript (ES modules)** and **Firebase (Spark free plan)**. No bundlers, no frameworks, no backend server, and no paid APIs.

---

## Files Included

- `index.html` — Application shell and all page views
- `styles.css` — Light & dark theme CSS variables and responsive styling
- `app.js` — All application logic, Firebase SDK (loaded from `gstatic` CDN), RBAC checks, draft autosave, and export formatters
- `firebase-config.js` — Your Firebase Web App configuration placeholders
- `firestore.rules` — Server-side Cloud Firestore security rules enforcing the invite-only allowlist and roles
- `README.md` — Setup & deployment guide

---

## Step-by-Step Setup & Deployment

### 1. Create a Free Firebase Project (Spark Plan)

1. Go to the [Firebase Console](https://console.firebase.google.com/) and click **Add project** (or **Create a project**).
2. Enter a project name (for example, `team-daily-reports`).
3. You can disable Google Analytics (not needed) and click **Create project**.
4. Confirm you are on the **Spark (free)** plan (this is the default—do **not** upgrade to Blaze).

### 2. Enable Google Sign-In

1. In the left sidebar, open **Build → Authentication** and click **Get started**.
2. Go to the **Sign-in method** tab and click **Google**.
3. Toggle **Enable** on, choose a **Project support email**, and click **Save**.

### 3. Create Cloud Firestore in Production Mode

1. In the left sidebar, open **Build → Firestore Database** and click **Create database**.
2. Choose a Firestore location close to your team and click **Next**.
3. Select **Start in production mode** and click **Create**.

### 4. Set Your Owner Email in `app.js` and `firestore.rules`

Before publishing the rules, replace `YOUR_EMAIL@gmail.com` with your own Google email address in **both** files:

1. Open `app.js` and update `OWNER_EMAIL` near the top:
   ```js
   const OWNER_EMAIL = "you@yourcompany.com";
   ```
2. Open `firestore.rules` and update `ownerEmail()` near the top:
   ```js
   function ownerEmail() {
     return "you@yourcompany.com".lower();
   }
   ```

> Use the exact Google email address you will sign in with. Both must match.

### 5. Paste and Publish `firestore.rules`

1. In the Firebase Console, open **Build → Firestore Database → Rules**.
2. Select all existing text in the editor and replace it with the entire contents of `firestore.rules` (with your owner email filled in).
3. Click **Publish**.

### 6. Copy Your Firebase Web App Config into `firebase-config.js`

1. In the Firebase Console, click the **gear icon** next to **Project Overview** → **Project settings**.
2. Scroll down to **Your apps** and click the Web icon (`</>`).
3. Register an app nickname (for example, `daily-reports-web`). Leave **Firebase Hosting** unchecked and click **Register app**.
4. Copy the `firebaseConfig` object values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`) and paste them into `firebase-config.js`.

### 7. Deploy to Vercel (Free Hobby Plan) as a Plain Static Site

1. Push `index.html`, `styles.css`, `app.js`, `firebase-config.js`, `firestore.rules`, and `README.md` to a GitHub/GitLab/Bitbucket repository (or deploy directly with `vercel` CLI).
2. In the [Vercel Dashboard](https://vercel.com/), click **Add New → Project** and import your repository.
3. Under **Build and Output Settings**:
   - **Framework Preset**: `Other`
   - **Build Command**: leave empty (toggle Override on if needed and leave blank)
   - **Output Directory**: `.` (or leave default if root files are served directly)
4. Click **Deploy**. Vercel will give you a live URL such as `https://your-app.vercel.app`.

### 8. Add Your Vercel Domain to Firebase Authorized Domains

Google Sign-In will block sign-ins from any domain not listed in Firebase Authentication:

1. In the Firebase Console, go to **Build → Authentication → Settings → Authorized domains**.
2. Click **Add domain** and add your Vercel domain (for example, `your-app.vercel.app`, plus any custom domain you attach).
3. If you test locally with a static server (for example `npx serve .` or `python3 -m http.server 8080`), `localhost` is usually already authorized by default.

### 9. Sign In & Add Your First Team Members

1. Open your deployed Vercel URL and click **Continue with Google** using your `OWNER_EMAIL` account.
2. On first sign-in, the app automatically creates your user document in Firestore (`/users/{your-email}`) with the **`super_admin`** role.
3. Open the **People** tab in the top navigation bar.
4. Enter each developer's Google email address, an optional display name, and choose their role (`Developer` or `Admin`), then click **Add to allowlist**.
5. Share your Vercel URL with your team—anyone on the allowlist can immediately sign in with Google. Anyone not on the allowlist will see a friendly *"You don't have access yet"* screen.

---

## Customizing Status Options, Note Chips & Colors

### Change Status Options or Quick-Pick Note Chips

Open `app.js` and edit `TASK_CONFIG` at the top of the file:

```js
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
```

### Change Theme Colors

Open `styles.css` and adjust any CSS custom properties inside `:root` (Light mode) and `:root[data-theme="dark"]` (Dark mode).
