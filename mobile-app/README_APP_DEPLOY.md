# VedNidan Healthcare — Free Lifetime Mobile & Desktop App Deployment Guide

All Customer, Doctor/Therapist Provider, and Admin features remain **100% identical** while running natively as an installable App.

---

## Option A: Instant 100% Free App (PWA — Zero Store Fees, Lifetime Access)
Works on **Android, iPhone/iPad, Windows, and macOS** directly from your Render URL:

1. Deploy this repository on **Render.com** (Free Plan).
2. Open your live site (`https://vednidan-healthcare.onrender.com`):
   - **Customer App:** `/` (Manifest: `/manifest.json`)
   - **Doctor & Therapist App:** `/provider.html` (Manifest: `/manifest-provider.json`)
   - **Admin Control App:** `/admin.html` (Manifest: `/manifest-admin.json`)
3. Tap **"Install App"** in the top banner or footer (or Chrome Menu `⋮ -> Install app`, or iPhone Safari `Share -> Add to Home Screen`).
4. Every update you push to GitHub + Render updates the installed app automatically!

---

## Option B: Download Real Android `.apk` File (100% Free via GitHub Actions)
No Android Studio required on your PC:

1. Go to your GitHub repository: `https://github.com/guptakeshav12/Vednidan_Healthcare`
2. Click the **Actions** tab at the top.
3. Select **"Build VedNidan Android APK (Free CI)"** -> Click **Run workflow**.
   - Enter your live Render URL (`https://vednidan-healthcare.onrender.com`) or leave the default.
4. Wait ~2–3 minutes -> Scroll down to **Artifacts** -> Download **`VedNidan-Healthcare-APK`**.
5. Unzip on Android and install `app-debug.apk` (includes VedNidan icon, full-screen mobile bottom navigation, Camera & GPS permissions, and all portals).

---

## Option C: PWABuilder (100% Free Play Store / Android APK Package)
1. Go to **https://www.pwabuilder.com/** (Free Microsoft tool).
2. Paste `https://vednidan-healthcare.onrender.com` and click **Start**.
3. Click **Package For Stores -> Android -> Generate Package** to download a signed Android APK / AAB for Google Play Store or Indus Appstore (Indus Appstore offers free developer listing in India!).

---

## Option D: Local Capacitor Build (If you have Android Studio)
```bash
cd mobile-app
npm install
npm run android:init
npm run android:open
```
Inside Android Studio: **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
