# Agora Teaching Platform Demo

Production-style sample that shows how to wire **Agora Web RTC** (video, screen share, device switching, network quality, active speaker) and **Agora RTM** (class chat + classroom signaling) into an online teaching UI.

## Tech stack

| Area | Choice |
|------|--------|
| Frontend | React 18, TypeScript, Vite 5, Tailwind CSS, Zustand |
| Backend | Node.js, Express |
| Realtime AV | `agora-rtc-sdk-ng` (mode `rtc`, codec `vp8`) |
| Chat | `agora-rtm-sdk` (channel messages) |
| Signaling / extras | Agora RTM typed channel messages |

## Prerequisites

1. [Agora](https://www.agora.io/) account — create a project and enable **RTC** and **RTM**.

### Do you need an Agora project?

**Yes.** Create a project in [Agora Console](https://console.agora.io/) and copy:

- **App ID** (always required) → put it in `server/.env` as `AGORA_APP_ID`.

Then choose **one** of these:

| Mode | Console setting | `server/.env` |
|------|-----------------|---------------|
| **Development (simplest)** | Turn **App certificate** **off** for the project (or use a test project without certificate). | Set `AGORA_APP_ID` to your real App ID. Leave `AGORA_APP_CERTIFICATE` as the placeholder `your_app_certificate_here` in `.env`. The server returns `token: null` and the client joins with `null` (not an empty string). |
| **Production (recommended)** | Keep **App certificate** **on**. | Set `AGORA_APP_ID` and paste the real **primary certificate** as `AGORA_APP_CERTIFICATE`. The server generates valid RTC + RTM tokens. |

If you paste a **fake** certificate or leave the placeholder while the console still has **certificate enabled**, Agora will reject the token (`INVALID_PARAMS: Invalid token`). The app now avoids sending a bogus token when no real certificate is configured.

## Setup

### 1. Server environment

```bash
cd server
cp .env.example .env
```

Edit `server/.env`:

```env
PORT=3001
CLIENT_ORIGIN=http://localhost:5173
AGORA_APP_ID=your_app_id
AGORA_APP_CERTIFICATE=your_app_certificate
```

Tokens are generated with the [`agora-token`](https://www.npmjs.com/package/agora-token) package (AccessToken v2):

- **`POST /generate-token`** — body: `{ "channelName": "my-class", "uid": 12345, "role": "publisher" }` (or `"subscriber"`). Returns `{ appId, token, channelName, uid }`.
  - `token` may be `null` when no certificate is configured (tokenless dev mode).
- **`POST /generate-rtm-token`** — body: `{ "userId": "12345" }` (string, must match RTM login uid). Returns `{ appId, token, userId }`.
  - `token` may be `null` when no certificate is configured.

### 2. Client (optional env)

```bash
cd client
cp .env.example .env
```

For local development, leave `VITE_API_BASE` empty so the Vite dev server proxies API calls to port `3001` (see `client/vite.config.ts`).

### 3. Install dependencies

From the repo root:

```bash
npm run install:all
npm install
```

Or install `server` and `client` separately with `npm install` in each folder.

## Run locally

From the **repository root**:

```bash
npm run dev
```

This starts:

- **API**: `http://localhost:3001`
- **Vite dev server**: `http://localhost:5173`

Open the app, enter your name, pick **Teacher** or **Student**, set a classroom name, and join. Use two browsers (or incognito) with different names to test host + audience.

### Run servers separately

```bash
# Terminal 1
cd server && npm run dev

# Terminal 2
cd client && npm run dev
```

## How Agora tokens work (short)

1. Your **backend** holds the **App certificate** (never ship it to the browser).
2. The client requests a token for a **channel name** and **integer uid** before `AgoraRTCClient.join`.
3. The token encodes time-limited privileges. This demo refreshes on `token-privilege-will-expire` / `token-privilege-did-expire` by calling `/generate-token` again.
4. **RTM** uses a separate token; the **user id string** must match the uid you use in `client.login({ uid })`.

Without a certificate (testing only), some Agora projects allow joining with app id only — production should always use tokens from your server.

## Feature list

| Feature | Implementation notes |
|---------|------------------------|
| Login + role | Name + teacher/student; uid generated randomly to avoid channel UID conflicts |
| RTC join/leave | `AgoraRTC.createClient({ mode: "rtc", codec: "vp8" })`, tracks via `createMicrophoneAudioTrack` / `createCameraVideoTrack` / `createScreenVideoTrack` |
| Mute / camera / screen share | Publish/unpublish and track `setEnabled` |
| Device pickers | `AgoraRTC.getMicrophones()` / `getCameras()` + `setDevice` on tracks |
| Active speaker | `enableAudioVolumeIndicator` + `volume-indicator` |
| Network quality | `network-quality` event |
| Chat | Agora RTM channel messages (`RtmChatService`) |
| Raise hand / approve | Agora RTM signal messages |
| Reactions | Agora RTM signal messages |
| Breakout rooms | Separate RTC channel names: `{main}-breakout-{roomId}`; assignments via RTM signals |
| Recording | Mock flag synced over RTM signals (wire Cloud Recording in production) |
| Whiteboard | HTML5 canvas + RTM signal messages (swap for [Agora Interactive Whiteboard](https://docs.agora.io/en/interactive-whiteboard/overview) if needed) |
| Class controls | Mute all, remove student, spotlight (pin), polling |
| Layouts | Grid / speaker / screen-focused |
| Bandwidth | `setEncoderConfiguration` high (`1080p_1`) vs low (`480p_1`) |

### RTM requirement

Interactive classroom controls now rely on RTM signaling. If RTM/Signaling is not enabled for your App ID, you can see errors such as:

- `Error Code 2 - Login is rejected by the server`
- response code `2010026`

Enable Signaling/RTM in Agora Console for your project to use chat and control signaling.

### Bonus / extension ideas

- **Virtual background**: Agora extension or WASM pipeline (see Agora video SDK extensions).
- **Noise suppression**: newer SDK audio APIs / extensions (check your `agora-rtc-sdk-ng` version docs).
- **Cloud Recording**: REST API + channel layout on the server; reuse the mock “REC” UI for status.

## Project structure

```
agora-teaching-platform-demo/
├── client/                 # React + Vite
│   ├── src/
│   │   ├── components/     # UI: video, chat, controls, whiteboard, devices
│   │   ├── hooks/          # useAgoraRtc
│   │   ├── pages/          # Login, Classroom
│   │   ├── services/       # api, agora/rtmChat
│   │   └── store/          # Zustand session
│   └── vite.config.ts      # dev proxy to server
├── server/
│   ├── controllers/        # Token HTTP handlers
│   ├── routes/
│   ├── utils/tokenGenerator.ts
│   └── index.ts
└── README.md
```

## Production checklist

- HTTPS for camera/mic/screen capture.
- Lock token TTL and renew before expiry (already hooked up).
- Rate-limit `/generate-token` and authenticate users.
- Consider Agora RTM 2.x / Signaling migration path if you standardize on newer products.

## License

Demo code — use and modify freely for integration testing with Agora.
