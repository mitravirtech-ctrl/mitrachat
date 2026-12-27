# MitraChat — Setup Guide

## 1. What Is Already Configured
- **Database**: Dedicated Neon PostgreSQL 18 project `MitraChat` (`royal-haze-42979339`, `aws-ap-southeast-1`) in your Neon account.
- **Object Storage**: Private Neon Object Storage bucket `mitrachat-media` on branch `br-sweet-violet-brxyj8y2`.
- **Schema & Owner Seed**: All 20 tables created via migration `001_initial_schema.sql`.
  - Default owner login (change password immediately in production):
    - Email: `admin@mitrachat.local` (configured in `server/.env`)
    - Password: see `ADMIN_PASSWORD` in `server/.env`

## 2. Running the Backend Server
```powershell
cd c:\Users\dell\MitraChat\server
npm run dev
```
Health check: `http://localhost:4000/health`

## 3. Optional External Credentials to Enable Full Cloud Features
Add these to `c:\Users\dell\MitraChat\server\.env`:
- **LiveKit Cloud (for live audio & video calls over any network)**:
  - Create a free account at https://cloud.livekit.io
  - Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- **SMTP Email (for real verification/reset/invite emails)**:
  - e.g. Resend SMTP or Gmail App Password
  - Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
  - When empty in dev mode, 6-digit codes are logged securely in the server console.

## 4. Configuring the Android App Backend URL
In `c:\Users\dell\MitraChat\mobile\src\lib\config.ts`, set `DEFAULT_API_URL` to your backend server's reachable HTTPS URL (or your PC's LAN IP like `http://192.168.1.x:4000` when testing on the same Wi-Fi). Users can also override the server URL directly from the Login / Settings screen without rebuilding the APK.

## 5. Building the Android Release APK
```powershell
cd c:\Users\dell\MitraChat\mobile
npx expo prebuild --platform android --non-interactive
cd android
.\gradlew.bat assembleRelease
```
Output APK: `c:\Users\dell\MitraChat\mobile\android\app\build\outputs\apk\release\app-release.apk`
