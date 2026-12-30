# PingChat

> **A standalone, mobile-first WeChat-style RP messenger + In-Person World for local LLMs** (**KoboldCpp**, **Ollama**, **LM Studio**, **TabbyAPI**, **OpenRouter**, and any OpenAI-compatible backend).

![License](https://img.shields.io/badge/license-MIT-green)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![Local First](https://img.shields.io/badge/100%25%20Local-Zero%20Cloud-07C160)

Built to make your characters feel **alive 24/7** on both **PC and mobile over local Wi-Fi** — real phone texting, autonomous group chats, **character-to-character private DMs you can spy on**, **in-person scenes (Office & custom rooms)** with bidirectional phone memory, and **isolated Sessions** to switch worlds anytime.

---

## Why PingChat?

Most LLM frontends treat every chat as a single isolated wall-of-text roleplay. **PingChat** turns your characters into real contacts on a phone:
- **Strict per-character knowledge isolation:** Tell Character A a secret in DM, then open a group with A & B — A knows the secret, B has no idea.
- **Characters text *each other* privately (Spy Mode):** Characters can DM another character behind your back (`Char A ↔ Char B`) while you observe in read-only mode.
- **Phone ↔ Real World Bridge:** Invite characters into your **Office** (or any custom room) for full face-to-face `*action*` RP — they remember what just happened on the phone, and can even pull out their phone mid-scene to text a group!
- **Live PC ↔ Phone Sync:** Chat on your PC and phone simultaneously over local Wi-Fi via Server-Sent Events (SSE) with conflict-safe syncing.

---

## Screenshots

| Desktop DM (Dark Mode) | Live Group Chat |
| :---: | :---: |
| ![Desktop DM](showcase/01_desktop_dm_frieren.png) | ![Live Group Chat](showcase/02_desktop_group_chaos.png) |

| Shared World Info (Lorebook) | Mobile View (Light Mode) |
| :---: | :---: |
| ![World Info](showcase/03_desktop_worldinfo.png) | ![Mobile View](showcase/04_mobile_group_light.png) |

---

## Features

- **Clean Messenger UI (Desktop + Mobile PWA):** 2-column desktop layout + full-screen mobile PWA over LAN, Dark & Light modes, custom global/per-chat wallpapers, fullscreen photo lightbox, right-click / long-press message menus, in-chat search, **Reply Privately (DM)** from any group message, clickable `@mentions` & `@All`, reaction hover tooltips, and per-chat Mute / global Do Not Disturb.
- **Real World / In-Person Scenes (`World` tab):** Step out of the phone into face-to-face RP rooms (starts with **Office**, plus unlimited custom locations). Full `*italic action*` + dialogue formatting, manual invite/leave or automatic AI visits from chat (`[[VISIT: Office]]`), and a two-way Phone Bridge so characters remember across phone and real-world scenes.
- **Bot-to-Bot Private DMs (Spy Mode):** Characters can open private 1-on-1 DMs with *each other* (`[[DM_CHAR]]`) with organic topic-driven exchanges while you observe in read-only mode.
- **Sessions / Workspaces (`Sessions` tab):** Organize different casts, chats, memories, and moods into separate sessions. Inactive sessions stay completely paused (no Living World or idle triggers) until you press **Play**.
- **SillyTavern Card Support (`.png` / `.json` V2 & V3):** Import character cards directly in the browser. Chats start clean instead of dumping a long `first_mes` wall (with an optional button to adapt `first_mes` into short phone texts).
- **Realistic Texting Flow:** Typing-aware multi-bubble mini-sleeper (holds off replying while you're actively typing a follow-up), live multi-bubble streaming with subtle typing sounds, realistic typing & reading delays, and selective idle follow-ups with `[[SKIP]]`.
- **Live Group Chats & Cross-Chat Memory:** Multiple characters converse organically with selective participation, hot-topic continuation, **Lively Mode (`⚡`)** boost, side-DMs, and AI-driven group creation or member management (`[[CREATE_GROUP]]`, `[[SEND_GROUP]]`, `[[ADD_MEMBER]]`, `[[REMOVE_MEMBER]]`).
- **Living World (24/7 Autonomous Activity):** Real-world clock awareness, live mood & status tracking, presence dots (`Online` / `Busy` / `Away`), spontaneous DM check-ins, and autonomous background group chatter with configurable sliding-window caps.
- **Playable Neural Voice Notes (0 Extra VRAM):** Built-in **Microsoft Edge Neural TTS** (`/api/tts`) with per-character voice, speed, and pitch — plus optional custom OpenAI/Kokoro TTS URL support.
- **Direct Photos & Custom Stickers:** Attach or paste (`Ctrl+V`) photos with normal chat text (supports KoboldCpp `mmproj` multimodal vision), and upload custom PNG/WebP/GIF stickers that both you and characters can send.
- **Rolling Long-Term Memory + Scoped World Info:** Automatic incremental chat summarization + keyword-triggered Lorebook entries with whole-word matching, per-character scoping, and a 3-entry cap per turn.
- **Real-Time PC ↔ Phone Sync:** Local persistence in `data/state.json` (git-ignored) with live SSE push (`/api/state/events`) and optimistic concurrency (`409` merge protection) so PC and mobile stay seamlessly in sync, plus JSON Export/Import backup.
- **Full Autonomy in UI:** Every prompt template (DM, Group, In-Person World, Memory, Living World), sampler preset (ships with a stabilized `IQ2_M` preset for Gemma 4 26B-A4B), and timing option is editable inside **Me & Settings**.

---

## Quick Start

### Prerequisites
- **Node.js** 18+
- **KoboldCpp** running locally on `http://127.0.0.1:5001` — or any OpenAI-compatible backend (**Ollama**, **LM Studio**, **llama.cpp**, **TabbyAPI**, **OpenRouter**, etc.) configured via optional **Model Name** and **API Key** in **Me → KoboldCpp & LAN**.

### Install & Run
```bash
git clone https://github.com/TestosMeu/PingChat.git
cd PingChat
npm install
npm run dev
```

Open `http://localhost:5175` in your browser (on Windows, you can also double-click `Iniciar_RP_Phone_UI.bat`).

### Opening on Your Phone (Same Wi-Fi)
1. Keep `npm run dev` running on your PC.
2. Inside the app, go to **Me → KoboldCpp & LAN** to copy your PC's local network URL (e.g. `http://192.168.1.XX:5175`).
3. Open that URL in your phone's browser and optionally use **Add to Home Screen** to run it fullscreen like a native app.
4. *(Windows Firewall)* If your phone cannot reach port `5175`, run this once in an elevated PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "PingChat (5175)" -Direction Inbound -Protocol TCP -LocalPort 5175 -Action Allow
   ```

---

## Tech Stack
- **Frontend:** React 19, TypeScript, Vite 6, `lucide-react`
- **Local TTS:** `msedge-tts` (via Vite `/api/tts` middleware)
- **LLM Proxy:** Vite `/kobold` proxy → `http://127.0.0.1:5001` (zero CORS on PC & LAN)

## License
MIT
