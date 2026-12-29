# PingChat

A standalone, mobile-first **WeChat-style RP messenger** for local LLMs (**KoboldCpp** and OpenAI-compatible backends).

Built to feel like a real phone messaging app on both **PC and mobile over local Wi-Fi** — no giant novel-style `first_mes` walls, no dev clutter in the chat view, and 100% user-editable prompts and settings.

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

- **Clean Messenger UI (Desktop + Mobile PWA):** 2-column desktop layout + full-screen mobile experience over LAN, Dark & Light modes, custom global/per-chat wallpapers, fullscreen photo lightbox, right-click / long-press message menus, in-chat message search, and per-chat Mute / global Do Not Disturb.
- **SillyTavern Card Support (`.png` / `.json` V2 & V3):** Import character cards directly in the browser. Chats start clean instead of dumping a long `first_mes` paragraph (with an optional button to adapt `first_mes` into short phone texts).
- **Realistic Texting Flow:** Send multiple texts freely, live multi-bubble streaming with subtle typing sounds, realistic typing & reading delays, and selective idle follow-ups aware of whether you're currently typing (with `[[SKIP]]` when staying quiet makes more sense).
- **Live Group Chats & Cross-Chat Memory:** Multiple characters converse organically with `@mentions`, quote replies, emoji reactions, and custom stickers. Characters remember recent activity from their private DM when chatting in a group (and vice versa), can side-DM you from a group, or create new groups on their own.
- **Living World (24/7 Autonomous Activity):** Real-world clock awareness, live mood & status tracking, presence dots (`Online` / `Busy` / `Away`), spontaneous DM check-ins, and autonomous background group chatter.
- **Playable Neural Voice Notes (0 Extra VRAM):** Built-in **Microsoft Edge Neural TTS** (`/api/tts`) with per-character voice, speed, and pitch — plus optional custom OpenAI/Kokoro TTS URL support.
- **Direct Photos & Custom Stickers:** Attach or paste (`Ctrl+V`) photos with normal chat text (supports KoboldCpp `mmproj` multimodal vision), and upload custom PNG/WebP/GIF stickers that both you and characters can send.
- **Rolling Long-Term Memory + Scoped World Info:** Automatic incremental chat summarization + keyword-triggered Lorebook entries with whole-word matching, per-character scoping, and a 3-entry cap per turn.
- **PC ↔ Phone Auto-Sync:** Data is saved locally to `data/state.json` (git-ignored) via Vite middleware so your PC and phone on the same Wi-Fi automatically share the exact same chats, contacts, and settings, plus JSON Export/Import backup.
- **Full Autonomy in UI:** Every prompt template, sampler preset (ships with a stabilized `IQ2_M` preset for Gemma 4 26B-A4B), and timing option is editable inside **Me & Settings**.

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
