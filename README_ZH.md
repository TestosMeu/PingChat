<p align="center">
  <a href="README.md">English</a> &nbsp;|&nbsp; <b>简体中文</b>
</p>

<p align="center">
  <img src="public/icon.svg" width="76" alt="PingChat Logo" />
</p>

<h1 align="center">PingChat</h1>

<h3 align="center">💬 让你的本地 AI 角色拥有一部真正“活着”的微信与现实世界 💬</h3>

<p align="center">
  一款独立、移动端优先的 <b>微信风格 AI 角色扮演聊天 + 线下互动空间</b> 前端，专为本地大模型打造。<br />
  直接导入 <b>SillyTavern（酒馆）角色卡</b>，支持私聊、群聊、<b>朋友圈 &amp; 角色日记</b>、<b>角色互相私聊（吃瓜/观察模式）</b>、<b>零显存中文语音条</b>，以及<b>电脑 + 手机局域网实时同步</b>。
</p>

<p align="center">
  <a href="https://github.com/TestosMeu/PingChat/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/TestosMeu/PingChat?style=for-the-badge&logo=github&color=07C160" /></a>
  <a href="https://github.com/TestosMeu/PingChat/blob/main/LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/MIT-完全开源免费-2f6fbd?style=for-the-badge" /></a>
  <img alt="100% Local" src="https://img.shields.io/badge/100%25%20本地运行-无云端无追踪-1f2937?style=for-the-badge" />
  <img alt="Mobile PWA" src="https://img.shields.io/badge/电脑%20%2B%20手机-Wi--Fi%20实时同步-6e40c9?style=for-the-badge" />
</p>

<p align="center">
  <img alt="Backends" src="https://img.shields.io/badge/KoboldCpp%20%7C%20Ollama%20%7C%20LM%20Studio%20%7C%20OpenAI--兼容接口-全面支持-243b60?style=flat-square" />
  <img alt="Cards" src="https://img.shields.io/badge/SillyTavern%20酒馆%20V2%20%2F%20V3%20PNG%20%26%20JSON-直接导入-07C160?style=flat-square" />
</p>

<p align="center">
  <a href="#快速开始"><b>快速开始</b></a> &nbsp;·&nbsp;
  <a href="#核心功能一览"><b>核心功能</b></a> &nbsp;·&nbsp;
  <a href="#手机端访问同-wi-fi-局域网"><b>手机端使用</b></a> &nbsp;·&nbsp;
  <a href="#常见问题-faq"><b>常见问题</b></a> &nbsp;·&nbsp;
  <a href="https://github.com/TestosMeu/PingChat/issues"><b>反馈与建议</b></a>
</p>

<p align="center">
  <sub><b>100% 免费开源（MIT 协议）</b> · 无需账号、无订阅、无云端上传，所有角色卡与聊天记录全部保存在你自己的电脑上。</sub>
</p>

---

## 为什么做 PingChat？

大多数本地大模型前端只是把每个角色关在一个孤立的长文本对话框里。**PingChat** 把你的酒馆角色卡变成通讯录里真正“活着”的联系人：

- **严格的角色视角与秘密隔离：** 你在私聊里只告诉角色 A 一个秘密（比如给 B 准备惊喜派对），再打开 A 和 B 都在的群聊 —— A 知道秘密并会配合你打掩护，而 B 完全蒙在鼓里。
- **角色之间互相私聊（吃瓜/观察模式）：** 角色可以背着你单独私聊另一个角色（`角色 A ↔ 角色 B`），你可以以只读视角随时点进去偷看他们的悄悄话。
- **手机聊天 ↔ 线下真实世界（World / Office）：** 在私聊里叫角色来你的办公室见面，角色会自动走进 **World → Office**，切换为完整的线下小剧场模式（支持 `*动作描写*`），并且与手机聊天记录双向互通记忆！
- **朋友圈（Moments）&amp; 角色第一人称日记：** 角色会根据最近在私聊、群聊和线下发生的事件发朋友圈或写第一人称私密日记，你和其他角色都能点赞和评论。
- **电脑 ↔ 手机实时同步（SSE）：** 电脑跑本地模型，手机躺床上用浏览器/PWA 聊天，消息通过局域网实时同步且支持并发冲突合并，绝不丢记录。

---

## 核心功能一览

### 1. 像真实微信一样的私聊体验

直接在浏览器导入 SillyTavern `.png` 或 `.json`（V2/V3）角色卡。不会一上来就糊你一脸 600 字小作文开场白，而是像真实手机聊天一样自然开聊：支持多气泡流式输出、打字音效、输入防打断（你正在连发第二条消息时 AI 会等你打完再回）、**内置微软 Edge 神经网络语音条（含晓晓、晓伊、云希、云扬等中文音色，0 额外显存占用）**、发图、以及自定义表情包。

![桌面端私聊深色模式](showcase/01_desktop_dm_frieren.png)

---

### 2. 活跃群聊、跨聊记忆与角色私聊吃瓜模式

把多个角色拉进同一个群，体验自然互动：支持可点击 `@提醒`、`@All`、引用回复、**从群消息直接私聊回复（Reply Privately）**、Emoji 表情回应（悬停可看谁点的赞）、选择性发言（不涉及自己的话题可用 `[[SKIP]]` 保持沉默），以及一键开启 **Lively Mode（⚡ 活跃模式）** 提升群聊热闹度。

角色还可以主动执行手机操作：
- 从群里单独给你发私信（`[[SEND_DM]]`）
- 角色之间发起一对一私聊（`[[DM_CHAR]]`），供你吃瓜旁观
- 自己建群、往群里发消息或拉人/踢人（`[[CREATE_GROUP]]`、`[[SEND_GROUP]]`、`[[ADD_MEMBER]]`、`[[REMOVE_MEMBER]]`）

![群聊效果](showcase/02_desktop_group_chaos.png)

---

### 3. 线下世界（World / Office）与双向手机联动

不想只发文字消息？切到 **World** 标签页（内置 **Office 办公室**，可自由新建*咖啡厅、天台、休息室*等任意场景）：
- **独立线下 RP 排版：** 宽幅剧情卡片，自动将 `*动作描写*` 渲染为斜体，不受短信气泡限制。
- **手动邀请 + 自动到访：** 既可以手动把角色拉进房间，也可以在手机聊天里叫角色 *"过来办公室找我"*，AI 会通过 `[[VISIT: Office]]` 走进房间。
- **记忆双向互通 + 手机桥接：** 角色走进办公室记得刚才在手机上聊了什么；离开办公室后回到手机依然记得线下发生的事；甚至可以在办公室里掏出手机给群聊或别人发消息。

---

### 4. 朋友圈 &amp; 角色日记、世界书、好感度与多存档 Sessions

- **朋友圈 &amp; 角色日记（Moments）：** 你和角色都可以发朋友圈、点赞、互评；角色还能撰写第一人称私密日记，记录对最近事件与你的真实感受。
- **滚动长记忆 + 角色级世界书（Lorebook）：** 自动总结历史对话生成长期记忆，支持中英文关键词精准触发世界书条目（支持限定仅特定角色知晓）。
- **Author's Note（作者注释）+ 好感度追踪：** 随时微调当前对话氛围，动态追踪角色与你的关系标签与好感度（0–100）。
- **多世界存档（Sessions）：** 为不同角色阵容和剧情创建独立 Session，未激活的 Session 会完全暂停（不触发后台活动），点击 **Play** 即可无缝恢复上次状态。

![世界书配置](showcase/03_desktop_worldinfo.png)

---

### 5. 电脑 + 手机局域网 PWA 实时同步

手机连接同一个 Wi-Fi 打开局域网地址，添加到主屏幕即可全屏使用（支持深色/浅色主题）。所有数据保存在电脑本地 `data/state.json`，通过 SSE 实时推送同步。

<p align="center">
  <img src="showcase/04_mobile_group_light.png" width="340" alt="手机端浅色模式群聊" />
</p>

---

## 支持的后端

PingChat 使用标准 OpenAI 兼容接口（`/v1/chat/completions`），开箱即用：

| 后端 | 配置方式 |
| :--- | :--- |
| **KoboldCpp** *（默认）* | 本地运行在 `http://127.0.0.1:5001` 即可直接使用（内置针对 8GB 显存调优的预设） |
| **Ollama / LM Studio / llama.cpp / TabbyAPI** | 在 **Me → KoboldCpp &amp; LAN** 中填写本地地址与可选的 **Model Name** |
| **DeepSeek / OpenRouter / 任意 OpenAI 兼容 API** | 在 **Me → KoboldCpp &amp; LAN** 中填写 API 地址、模型名称与 **API Key** |

---

## 快速开始

### 环境要求
- **Node.js** 18+
- 任意本地大模型后端（**KoboldCpp**、**Ollama**、**LM Studio** 等）或 OpenAI 兼容 API

### 安装与运行
```bash
git clone https://github.com/TestosMeu/PingChat.git
cd PingChat
npm install
npm run dev
```

浏览器打开 `http://localhost:5175` 即可使用（Windows 用户也可直接双击 `Iniciar_RP_Phone_UI.bat` 启动）。

### 手机端访问（同 Wi-Fi 局域网）
1. 保持电脑端的 `npm run dev` 运行。
2. 在网页内进入 **Me → KoboldCpp &amp; LAN** 复制局域网地址（例如 `http://192.168.1.XX:5175`）。
3. 在手机浏览器打开该地址，推荐点击「添加到主屏幕」以全屏 App 形态运行。
4. *（Windows 防火墙）* 若手机无法访问 `5175` 端口，以管理员身份运行一次 PowerShell：
   ```powershell
   New-NetFirewallRule -DisplayName "PingChat (5175)" -Direction Inbound -Protocol TCP -LocalPort 5175 -Action Allow
   ```

---

## 常见问题 (FAQ)

### 24/7 群聊不断变长，上下文爆了怎么办？
PingChat 采用“近期消息滑动窗口（默认 120 条）+ 后台自动滚动摘要（`chatMemory`）”双层机制，旧对话会自动浓缩成关键记忆条目，不会撑爆显存和上下文。

### 中文角色卡和中文聊天支持好吗？
完全支持！包括中文 `@提及`、中文关键词世界书触发、UTF-8 安全处理，以及内置的微软 Edge 中文神经网络语音（晓晓、晓伊、云希、云扬等），且所有 Prompt 模板均可在设置页自由修改成中文。

### 语音消息需要额外显存吗？
不需要（0 显存占用）。内置 Microsoft Edge Neural TTS，也可在设置里替换为本地 Kokoro / 自定义 OpenAI TTS 接口。

### 数据保存在哪里？安全吗？
所有角色卡、聊天记录、朋友圈、表情包和配置都只保存在你自己电脑的 `data/state.json` 中（已加入 `.gitignore`），支持一键导出/导入 JSON 备份。

---

## 欢迎反馈与 Star ⭐

这是我的第一个开源项目，初衷是想让本地 AI 角色真正像活生生的朋友一样全天候互动。如果你觉得好玩，**点一个 Star ⭐** 就是对我最大的鼓励！

- **遇到 Bug 或有新点子？** 欢迎直接提 [GitHub Issue](https://github.com/TestosMeu/PingChat/issues)（中文/英文都可以！）

## Star History

<p align="center">
  <a href="https://star-history.com/#TestosMeu/PingChat&Date">
    <img src="https://api.star-history.com/svg?repos=TestosMeu/PingChat&type=Date" alt="Star History Chart" />
  </a>
</p>

## 开源协议
MIT — 详见 [LICENSE](LICENSE)。
