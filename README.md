# TerminalOS

The home for all your AI agents. One app, one shared brain you can see, and the agent of your choice: Claude, Codex, Gemini, GitHub Copilot, Cursor, OpenCode, Qwen Code, or any other agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com).

*TerminalOS was called ClaudeOS until version 0.3.65. Your brains, chats and settings carry over unchanged.*

## Download

| | Download | Needs |
|---|---|---|
| **Windows** | [**ClaudeOS-Setup.exe**](https://github.com/DesertDayDream/ClaudeOS/releases/latest) | Windows 10 or 11 (64-bit) |
| **Mac** | [**ClaudeOS.dmg**](https://github.com/DesertDayDream/ClaudeOS/releases/latest) | Apple silicon (M1 or later), macOS 13.5 or newer |

Both links open the latest release: pick the file for your computer under **Assets**, `ClaudeOS-Setup-<version>.exe` for Windows or `ClaudeOS-<version>-arm64.dmg` for a Mac. The other files there are used by automatic updates.

**Windows:** run the installer (no admin rights needed). Because it isn't signed, Windows may say it protected your PC: click **More info**, then **Run anyway**.

**Mac:** open the `.dmg` and drag TerminalOS into **Applications**, then open it. Because it isn't signed by Apple, the first time macOS says it can't verify it: click **Done**, open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** next to TerminalOS and confirm. After that it opens normally.

Everything is included. On first start TerminalOS offers to install [Claude Code](https://claude.com/claude-code) or [Codex](https://developers.openai.com/codex/cli) if you don't have either, then you sign in. Other agents install from **Apps → Accounts** with one click. Both apps update themselves (⚙ → **Check for updates**, with **Roll back**).

## What each agent can do

| | Claude | Codex | Other agents (Gemini, Copilot, Cursor… via ACP) |
|---|---|---|---|
| Works in the brain's folder with its shared memory and team | ✓ | ✓ | ✓ |
| Allow / Deny cards | ✓ | ✓ | ✓ |
| Plan steps, tool lines, thinking, subagents in the reply | ✓ | ✓ (reasoning summary) | ✓ when the agent sends them |
| Picks up the conversation where it left off; attached images | ✓ | ✓ | ✓ when the agent supports it |
| Model and effort picker | ✓ | ✓ | ✓ the agent's own list (loaded once it has started and signed in) |
| Token meter / plan limits | ✓ / ✓ | ✓ / ✓ | context size and cost when the agent reports them / not reported to other apps |
| Plan only | ✓ | ✓ | ✓ switches to the agent's plan mode, and stops the turn if it changes anything without asking |
| Linked brains (read-only) | ✓ | ✓ | ✓ |
| Edit, Retry, side questions (`/btw`) | ✓ | ✓ | ✓ |
| Put files back on Edit/Retry | ✓ (Claude Code checkpoints) | – | – |
| Background tasks (`run_model_task`) and fallback on a usage limit | ✓ | ✓ | ✓ (falls back to Claude) |
| "Sign in again" button | ✓ | ✓ | ✓ |
| Advisor model, Fast mode | ✓ | – (Claude-only features) | – (Claude-only features) |

On Codex and the other agents, Edit and Retry start a new session that gets the chat up to that point as a transcript, because their sessions can't be cut back to an earlier message.

## What's in it

- **The cloud** is Claude's memory. A new brain starts as an empty cloud; every memory Claude saves appears as a glowing dot.
- **The Memory tab** lists every memory and searches them; matching dots stay lit. Click a dot or a row to read the whole memory, edit it, or delete it (you can undo, and deleted memories are kept in `~/.claudeos/trash.jsonl`).
- **The spheres** are employees: one per skill (`SKILL.md`). Each gets a name for good and sits at its own desk. Idle, it leans back and looks at you over its monitor; working, it leans in and its screen scrolls. Write a new skill and a new hire appears.
- **The Manager is the chat.** Employees specialize through reusable skills, tools and saved project knowledge. By default the Manager loads the relevant employees' skills and does their work in the same session, with visible employee badges and a persistent progress plan. Separate or parallel sessions run only when you request them; each fresh context adds usage.
- **Benchmark** compares two of your real setups on the same work, in three steps: pick who competes (any TerminalOS brain, on Claude or Codex, or your own Claude Desktop / Codex setup), what they work on (an empty folder, a test task with automatic checks, or a copy of your project, so neither touches the original), and the model, effort and permissions both use. Press Run: each side opens in its own window (TerminalOS in a live viewer window, Claude Code or Codex in a console window with your plugins, MCP servers, skills and sign-in) and works at the same time, or one after the other when only one copy of an app can be open. TerminalOS measures time, model calls, tools and fresh, cached and output tokens from each side's own session log, checks test tasks in a real browser, and with several rounds shows the medians and lets the sides alternate who goes first. The first time, Claude Code asks whether to trust the benchmark folder; answer it once in its window. Data stays under `~/.claudeos/benchmarks`.
- **The Team tab** is a task board: each employee shows what it's working on (also floating over its head) or how its last run went. Click one to see its recent runs: the task, whether it finished, was stopped or failed, how long it took, Claude's answer and the files that employee wrote.
- **App logos** show which apps each employee works with, in the Team tab, on its board and under its sphere: integrations its `SKILL.md` calls (like `mcp__claude_ai_Gmail__…`), apps it names ("Google Drive"), and integrations it really used in its runs. A bright logo is connected in Claude; a faded one isn't set up, failed or needs approval (the board says which). TerminalOS checks your integrations with `claude mcp list` every 10 minutes.
- **Add an app** (Team tab) connects Claude to more apps without the terminal. Pick a logo: Notion, Linear, Asana, HubSpot, Stripe and Sentry are added for you and your browser opens once to sign in; Blender runs a local server (needs uv and the Blender MCP add-on); Gmail, Google Drive, Calendar, Canva and Slack are claude.ai connectors you turn on at claude.ai. *Other app* takes any MCP address or command. Choose *This brain only* or *All my projects*. The same panel shows what's connected, with *Sign in* and remove buttons. It runs `claude mcp add`, `login` and `remove` for you.
- **Hire, edit and fire** without asking Claude: *+ Hire an employee* at the top of the Team tab writes a new `SKILL.md` (a name, a description Claude uses to pick it, and its instructions). Click an employee for *Edit SKILL.md* or *Fire*; a fired employee's folder goes to `~/.claudeos/trash/skills` and *Undo* brings it back with the same name. Only the brain's own team can be changed here; your personal and plugin skills open read-only.
- **Share an employee with a friend:** *Share* on an employee's desk puts their skill folder (`SKILL.md` and any scripts) in a secret gist on your GitHub account and copies the link. Only the skill travels; their name, file cabinet, chats and memories stay with you. Your friend presses *+ From link*, pastes it, sees who sent it and which files (with a warning when there is code), and hires them, renamed if they already have one. You can delete the gist on GitHub at any time.
- **Token use:** under the chat, a meter shows how many tokens each message resends and whether the cache is still warm; each reply shows what it read and wrote. **Wrap up** saves what matters to the brain and starts a fresh chat that gets a short handover, and TerminalOS suggests it when a chat gets big or the cache has expired.
- **The chat** runs Claude inside the brain's folder. Pick the model (Fable, Opus, Sonnet, Haiku) and the effort under the message box; the brain keeps your choice. You watch the employees it hands work to light up at their desks. Anything that needs your OK, from the Manager or an employee, shows up as an Allow / Deny card (the Chat tab gets a dot).
- **Any agent:** the list left of the model picker switches who answers: Claude, Codex, or one of the agents under **Apps → Accounts → More agents**: Gemini (Gemini CLI, with a Gemini API key or a Google Cloud account), Antigravity (Google's agent for personal Google accounts), GitHub Copilot, Cursor, OpenCode and Qwen Code, each with a one-click install. **Add an agent** there takes any other [ACP agent](https://agentclientprotocol.com/overview/agents) by the command that starts it (for example `goose acp`). These agents work in the brain's folder with its shared memory (passed to them as an MCP server), ask before running commands with the same Allow once / Allow for session / Deny cards, and sign in with their own accounts the first time (a browser page opens when needed). Linked brains, side questions (`/btw`), Edit and Retry stay with Claude.
- **Claude or Codex:** the list left of the model picker switches who answers. Codex (OpenAI's coding agent, signed in with your ChatGPT account; TerminalOS offers the sign-in the first time) works in the same folder with the brain's shared memory and team, and the model and effort lists show its own models. Switching mid-chat hands the other one what it missed. Codex uses its App Server for live approval cards: Allow once, Allow for session, Deny, and Cancel turn. Ask first reviews untrusted commands; Accept edits and Auto ask when Codex requests permission; Plan only is read-only; Don't ask requests full access. Managed policies may still deny an action. Desk tools that run outside the sandbox stay off unless Don't ask is selected. Edit and Retry don't work once Codex has answered in a chat.
- **Chats:** each brain keeps as many chats as you like. *New chat* starts a fresh one; *Chats* lists them all, newest first, with a search over every message. Rename (✎, or double-click the title) and delete (×; it goes to the brain's chat trash). Each chat runs on its own: leave one working and start another, and a dot tells you it's still going. The team's reports always go back to the chat that sent the brief.
- **Edit, retry, rewind:** hover one of your messages for *Edit* (change it and send it again) or *Retry*; a reply has *Retry* too. The chat goes back to that point, and Claude forgets what came after (Claude Code's `--resume-session-at`). If Claude changed files since, you choose whether to put them back too (its file checkpoints; changes made with shell commands aren't tracked).
- **/ and @ in the message box:** `/` lists TerminalOS's commands (`/new`, `/wrap`, `/engine codex`, `/model opus`, `/effort high`, `/mode plan`, `/usage`, `/schedule`, `/plugins`), Claude Code's own (`/compact`, `/init`, `/review`…) and every skill. `@` finds files in the chat's folder and tells Claude where they are.
- **Claude's plan and subagents:** when Claude makes a task list, it shows above the message box with what's done and what it's on. A subagent (Explore, Plan…) is one line in the reply; open it for the steps it took.
- **Code** in replies and diffs is coloured by language (JavaScript/TypeScript, Python, C-family, Verse, shell, JSON, HTML, CSS, SQL, YAML, diff).
- **Plan usage:** under the token meter, your 5-hour and weekly limits as Claude Code reports them with each reply, and when they reset (click for details, or `/usage`).
- **Review comments:** click any line of a diff (Claude's edits in the chat, or the Git tab's changes) to comment on it. The comments gather above the message box; *Send to Claude* sends them as one message with the file, line and code.
- **Live preview:** links to a local dev server (`http://localhost:…`) open in the panel beside the chat with an address bar (Ctrl+click: your browser). Claude can open it too (`show_preview`) after starting a server in the Terminal tab.
- **Scheduled tasks** (⏰ in the chat bar, `/schedule`, or ask Claude): a prompt that runs once or every few hours, day, weekday or week, each run as a new chat; you're notified when it answers. TerminalOS has to be running; a run missed while it was closed happens when it starts.
- **Plugins:** *Plugins…* in the Apps panel (or `/plugins`) browses every plugin of your Claude Code marketplaces, installs, uninstalls and turns them on and off, and adds marketplaces. A command a marketplace wants to run is shown to you first.
- **Voice:** 🎤 dictates into the message box. In the Windows desktop app it opens Windows voice typing (Win + H, free and built in); in a browser it uses the browser's speech recognition (needs the internet and the microphone).
- **Theme:** ⚙ → Theme: dark, light or the same as your computer. The 3D view stays a night sky.
- **Fast replies:** each chat keeps its Claude running between messages, so a follow-up starts answering in a second or two instead of relaunching Claude. An idle chat's Claude quits after 20 minutes and starts again (where the chat left off) at your next message.
- **Attachments:** paste a screenshot (Ctrl+V), drop files on the chat, or click 📎. Files are saved in the brain's `attachments/` folder; images go to Claude directly and show as thumbnails in the chat.
- **Whiteboard:** ✏️ (beside 📎) opens a drawing board to show Claude a visual change: pen, highlighter, arrows, boxes, circles, text and colors. Paste a screenshot (Ctrl+V) to draw on top of it, then *Send to chat* attaches the sketch to your message.
- **Work in a project folder:** *Brain folder* in the chat bar picks the folder a new chat works in (before its first message). There it works like a Claude Desktop session: that folder's `CLAUDE.md`, settings, MCP servers and Claude Code memory apply, with the brain added beside it.
- **Tools** (chat bar), per chat: **Browser** gives Claude a Chromium window of its own to read sites and check pages (Playwright, through `npx`; sign-ins kept in `~/.claudeos/browser`); **Claude in Chrome** lets it use your real Chrome (needs the extension); **Computer use** lets it take screenshots and use the mouse and keyboard on this PC (Windows).
- **The Terminal tab** holds real terminals you and Claude share (xterm.js, like VS Code's: PowerShell on Windows, zsh on a Mac): colours, Tab completion, Ctrl+C, and full-screen programs such as vim, less, htop or Claude Code itself. Claude runs dev servers, watchers and builds there (it asks first, like any command), you watch them, type your own commands and stop them. Select text and press Ctrl+C to copy; Ctrl+V pastes. Drag the panel's left edge to make it wider.
- **The Git tab** shows the open chat's repository (or any other one): branch and how far it is from its upstream, changed files with their diffs, worktrees (create one per branch, open a terminal in it, or point a new chat at it), pull requests with their review state and checks, and the CI runs of the current branch (open the failed log, re-run the failed jobs). Pull requests and CI come from GitHub's `gh` CLI; run `gh auth login` once in the Terminal tab.
- **Side sessions:** Claude can hand a separate task to a new chat that runs beside this one (it shows in *Chats* as a side session you can open and talk to). When it finishes, its report comes back to the chat that started it.
- **The Artifacts tab** shows the pages Claude publishes: reports, dashboards, mock-ups, small tools, as one HTML file each. Click *Open* to see one full size in your browser. They're served on their own port (the app's port + 10) in a sandbox, so a page can't reach TerminalOS itself.
- **Queue:** in the chat, *Queue* (beside *Send*) saves a request and its attachments for the team instead of sending it. Queue several, then press *Send to team* above the message box: the Manager briefs them all at once. Files put in the brain's `inbox/` folder show up in the queue too. The Activity tab shows each brief above the log, who's on what, each employee's report and what it cost.
- **Linked brains:** from the brain menu, choose *Link brains…* to let this brain use another one. Claude here can read the linked brain's memory (never change it) and hand its team tasks, which run in that brain and send back the answer. Its skills show in the Team tab with a *Copy* button. Linked brains float beside the cloud.
- **Brains** are folders. Make as many as you like (one per project, client or idea) and switch between them from the name under the title.

## Efficient by design

- **Every brief task is checked before it counts.** A cheap reviewer (Haiku) with a fresh context reads the task, the employee's report and what changed (new files in the task folder, the project's git diff). If it finds concrete problems, the employee gets one fix turn in the same warm chat; the review goes into the task's log.
- **Models by role.** The chat's model does the work; with **Auto advisor** (the default), a Sonnet or Haiku chat consults Opus on hard steps (Claude Code's advisor), usually cheaper than running everything on Opus. Pick another advisor or turn it off beside the effort setting.
- **Effort to match the request.** Every chat is told to answer small things directly, keep a normal job in one employee, and send wide searches to a read-only helper that returns a short summary.
- **Parallel only where it helps.** Side sessions in a project that uses git each work in their own worktree and branch, so they never collide; the chat that started them merges the branch.
- **Lean context.** TerminalOS's instructions are sent once per chat (cached), memory searches return only matching notes, and **Compact brain** (Master operations, the top bar and the Memory tab) shrinks oversized memory with a backup and Undo.

## Lab benchmark (Harbor)

The Benchmark tab's **Lab benchmark** page measures TerminalOS the way AI labs measure agents: with
[Harbor](https://harborframework.com) (the Terminal-Bench harness). TerminalOS and plain Claude Code (what Claude Desktop runs)
each do the same task several times. Every attempt runs in a fresh container with the same model and effort, and is checked automatically. Pick **Terminal-Bench 2.0 · Quick 10** (a fixed, varied set of ten tasks from the industry-standard agent benchmark, each scored by its own tests), the full 89 tasks, or an AI Bench task.

- **No terminal:** a setup checklist installs and starts Docker Desktop, installs Harbor (with TerminalOS's own copy of uv, so no
  Python is needed) and connects Claude. Every step is a button.
- **No API keys:** *Connect* signs in with your Claude subscription in the browser (`claude setup-token`, run hidden). The token is
  encrypted (Windows data protection, or a key in the Keychain on a Mac) and only goes into the benchmark's environment; API-key variables are removed from it.
  Runs count toward your plan's usage limits and run one at a time; a run that hits the limit pauses the job.
- **What TerminalOS brings:** the TerminalOS contestant is Claude Code plus what a TerminalOS chat adds: the CLAUDE.md foundations, the
  runtime context, the brain's instructions and skills, and a copy of its shared memory over the same memory server. The desk tools
  (terminal, artifacts, approval cards) need the app's own server and aren't in the container.
- **Results:** solved attempts, score (browser behaviour and robustness tests run on this PC on the files each attempt left), time,
  tokens, the API-price cost Claude Code estimates (you pay nothing extra), cost per solved task, and a bootstrap chance that
  TerminalOS is cheaper or better. Attempts alternate which side goes first.

## Build the desktop app yourself

`npm install`, `npm run desktop:setup`, then `npm run build:desktop`. On Windows that makes
`dist/desktop/ClaudeOS-Setup-<version>.exe` (`npm run desktop:finish` also runs the checks); on a Mac,
`dist/desktop/ClaudeOS-<version>-<arch>.dmg`. Each platform builds its own app. To publish a version, attach
both (and the files `build:desktop` makes beside them) to one GitHub release. See
[desktop/README.md](desktop/README.md) for details.

## Task-based model selection

Managers and employees receive shared model-selection guidance on every new run. `model_catalog` lists installed providers and the models/efforts in Codex's local cache; a listed model does not guarantee remaining quota or tool compatibility. Employees use `run_model_task` for a bounded specialist task, and Managers can attach `selection` to each `post_brief` task.

Use `complexity: simple` for extraction/formatting, `standard` for ordinary implementation/writing, and `complex` for architecture or difficult debugging. Auto follows the caller's provider. Claude defaults to Haiku/Sonnet/Opus respectively; Codex keeps the caller's model (or the first locally offered model) and chooses a supported effort. An employee can select another catalog model with a task-specific reason. Choices and switches appear in task logs and specialist results.

Routed tasks try the other installed provider once on a usage-limit error, carrying recent actions and instructions to verify current state before continuing. `requiredEngine` blocks incompatible provider substitution; `fallback: false` preserves an exact-model requirement. Authentication, permission and ordinary task errors are reported without fallback. Specialist calls keep approvals and cannot recursively delegate. This routing covers team briefs and `run_model_task`; ordinary ongoing chat turns, linked-brain handoffs, grading/coaching and external model processes retain their existing behavior. No automatic quality-based model ranking is claimed.

## The easy way: ClaudeOS.exe (Windows)

If someone gave you `ClaudeOS.exe` or the installer, you don't need anything else first. On a PC without an AI agent signed in, TerminalOS opens on **Connect your AI**: *Install* runs the official installer of [Claude Code](https://claude.com/claude-code) or [Codex](https://developers.openai.com/codex/cli) (no admin rights or Node needed), then *Sign in* opens the sign-in page in your browser. One of the two is enough; with only Codex, chats run on Codex. Both can also be installed and signed in later from Apps → Accounts. TerminalOS finds them however they were installed (native installer, npm, winget), even without a restart. Double-click `ClaudeOS.exe`: it opens TerminalOS in a window of its own (Edge or Chrome app mode) and puts an icon in the system tray (click it to bring the window back, right-click to quit). Press **Ctrl+Alt+O** anywhere to bring TerminalOS forward. The ⚙ button next to the brain name sets the hotkey, notifications (when an answer lands or Claude needs your OK while you're elsewhere; with no window open the tray shows them) and **Start with Windows** (tray only at sign-in). It has Node and the memory server built in. Windows may warn that it's from an unknown publisher, because it isn't signed. Its log is in `~/.claudeos/claudeos.log`.

To build it yourself from this folder: `npm install`, then `npm run build:exe`. The result is `dist/ClaudeOS.exe` (about 90 MB), with the TerminalOS icon from `assets/icon.ico`. To change the icon, edit `scripts/make-icon.mjs` and run `npm run icon` before building.

## What you need to run it from this folder

- [Node.js](https://nodejs.org) 18 or newer
- [Claude Code](https://claude.com/claude-code) (the native installer), opened once with `claude` so you are logged in
- Only for the Creative team's video skills: [ffmpeg](https://ffmpeg.org) and Python 3.10+ with `pip install numpy pillow faster-whisper`

## Start it

- **Windows:** double-click `Start TerminalOS.cmd`.
- **macOS / Linux:** run `./start.sh` (or `npm start`).

It installs itself the first time, starts a small local server, and opens http://localhost:4747 in your browser.

The first time, TerminalOS asks you to set up your first brain. Give it a name (or keep the suggested **Brain**), choose where the folder goes (your Desktop by default), and pick how it starts:

- **Empty:** a blank cloud with no team of its own. Hire employees from the Team tab, or ask Claude to write skills.
- **Creative team:** six skills for short videos (reel, pixel, quill, radar, relay, pulse) and starter brand rules.

Or choose **Use a folder I already have** to turn an existing project into a brain.

## What a brain folder contains

TerminalOS only ever adds what a folder is missing. It never overwrites or deletes your files.

| File | What it is |
|---|---|
| `brain/memory.jsonl` | The brain's memory, run by the official `memory` MCP server. Copy it to back it up. Point other agents (Codex, Claude Desktop) at this file to share the brain. |
| `.mcp.json` | Connects Claude Code to that memory server. |
| `CLAUDE.md` | The habits: search the brain before answering, save decisions after, hand work to the right skill. `AGENTS.md` points other agents at the same rules. |
| `.claude/settings.json` | Hooks that tell TerminalOS which skill is working. |
| `.claude/skills/` | The brain's own team. |

## Where your data lives

The app folder holds only code, so you can move it, update it or zip it and give it to someone. Your own data is in `~/.claudeos` (`C:\Users\<you>\.claudeos` on Windows): the list of brains, each brain's chats (`chats/<brain>/`, deleted ones in `trash/` there), each brain's inbox and briefs (`manager/`), published artifacts (`artifacts/`), the Browser tool's profile (`browser/`), employee names and the activity log. Set `CLAUDEOS_HOME` to keep it somewhere else.

## Privacy and safety

- Everything runs on your computer. The server only listens on `127.0.0.1`, and the chat only accepts requests from the TerminalOS page itself, so other websites can't send Claude commands.
- What Claude reads is sent to Anthropic, as with any Claude Code session. Don't put passwords or keys in a brain.
- Computer use and the browsers are off until you turn them on for a chat. With computer use on, Claude can click and type anywhere on your screen: keep an eye on it, and press Stop to end it.

## Credits

The Creative team template is adapted from [bekhruztbx/ai-creative-team](https://github.com/bekhruztbx/ai-creative-team) (MIT, see `templates/creative/skills/LICENSE-ai-creative-team`). The 3D view uses [three.js](https://threejs.org); the terminal uses [xterm.js](https://xtermjs.org) and [node-pty](https://github.com/microsoft/node-pty) (both MIT). App logos are from [Simple Icons](https://simpleicons.org) (CC0); the brands belong to their owners.
