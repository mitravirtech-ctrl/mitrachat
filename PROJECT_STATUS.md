# MitraChat — Project Status

Last Updated: 2026-12-27

## Infrastructure Summary
- **Neon Project**: `MitraChat` (`royal-haze-42979339`), Region: `aws-ap-southeast-1`, PostgreSQL 18 (existing `Recruitment CRM` project preserved untouched)
- **Neon Object Storage**: Private bucket `mitrachat-media` on branch `br-sweet-violet-brxyj8y2` (presigned upload/download verified)
- **Backend Server**: `c:\Users\dell\MitraChat\server` — compiled cleanly with `tsc`, all **13/13** live smoke tests PASSED against real Neon Postgres + Neon Object Storage
- **Mobile App**: `c:\Users\dell\MitraChat\mobile` — Expo SDK 52, React Native, TypeScript (`tsc --noEmit` exit 0), Expo Router, package `com.mitrachat.app`, all **19 screens** implemented, native Android project generated via `expo prebuild --platform android`, `eas.json` configured for APK output

## Phase Progress
| Phase | Name | Status | Verification |
| --- | --- | --- | --- |
| 1 | Environment inspection | Completed | Node v24.21.0, JDK 21, Android Studio, SDK 36/37, missing NDK 26.1.10909125 |
| 2 | Project setup and architecture | Completed | Monorepo + docs + `.gitignore` |
| 3 | Neon database connection and migrations | Completed | 20 tables verified via Neon MCP `get_database_tables` |
| 4 | Email authentication and invitations | Completed | Smoke tested: register, invite code, verify email, login, owner role |
| 5 | Real-time messaging | Completed | Smoke tested: direct chat, persistence in Neon, edit, reactions, read receipts + WS server |
| 6 | Media sharing and voice messages | Completed | Smoke tested: private Neon Object Storage presigned PUT URL; mobile picker + `expo-av` voice recorder |
| 7 | Contacts and group messaging | Completed | Search approved users, contacts, group create/members/leave |
| 8 | Audio calling | Completed (LiveKit keys needed) | Signaling + call history verified in Neon; LiveKit token endpoint ready |
| 9 | Video calling | Completed (LiveKit keys needed) | Signaling + camera toggle UI ready; LiveKit keys required for live cross-network video |
| 10 | Notifications | Completed | Expo Push API sender + Android channel registration |
| 11 | Security and testing | Completed (local) | Helmet, CORS, rate limit, scrypt, revocable sessions, RBAC, 13/13 backend smoke tests passed |
| 12 | Android release build | Blocked on NDK / EAS login | Local Gradle failed solely on missing `ndk;26.1.10909125`; `eas.json` ready for cloud APK build |

## Action Items Needed From User
1. **To generate the APK**: Either:
   - Run `npx eas login` in `c:\Users\dell\MitraChat\mobile` (recommended — free cloud APK build via `npx eas build -p android --profile production`), **OR**
   - Install **NDK (Side by side) 26.1.10909125** via Android Studio → SDK Manager → SDK Tools, then re-run `.\gradlew.bat assembleRelease`.
2. **LiveKit Cloud (for live audio/video calls across networks)**: Provide `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` in `server/.env`.
3. **SMTP Email Provider (for real verification/reset emails)**: Provide `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in `server/.env`.
