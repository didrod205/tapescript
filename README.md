# Tapescript

Voice notes and meeting recordings for Obsidian, with timestamps you can click. Pro turns them into transcripts and meeting summaries; **free to try: 10 minutes a day, no key and no card.**

Record from the status bar, drop a timestamp into your note whenever something important is said, and later click that timestamp to hear the exact moment again. It also works for audio you already have: open any recording or podcast in the player and mark moments while you listen.

![Timestamped meeting notes next to the player](docs/overview.png)

## Free features

- **Record** from the ribbon or the command palette. Pause and resume from the status bar. Recordings are saved to a folder you choose (`Recordings` by default) and embedded in the note you were writing.
- **Insert timestamp** while recording or listening. You get a normal Markdown link like `[12:41](obsidian://tapescript?...)` that opens the player at 12:41 when clicked. Give the command a hotkey and you never have to leave the keyboard.
- **Player** in the sidebar with skip back/forward, playback speed (0.75x to 2x) and a seek bar. Right-click any audio file and choose "Open in Tapescript player".
- Works on desktop and mobile. Nothing leaves your device.

## Pro: transcripts and summaries

- **Transcribe with timestamps.** Every paragraph of the transcript starts with a clickable timestamp, so you can jump from text to audio. No API key, nothing to install. About 30 seconds for a 4 minute recording.
- **Summarize.** One command adds a summary, the decisions that were made and a checklist of action items above the transcript.
- 3 hours of audio per day, 16 languages or auto-detect.
- **Free daily trial, no key needed:** 10 minutes of transcription and 2 summaries a day. The player and the settings show what is left, and it resets at midnight UTC. When a recording is longer than what is left, or the trial is used up, Tapescript shows a dialog where you can get Pro or enter a key.

![Transcript with summary and action items](docs/transcript.png)

![Free trial counter in the player](docs/trial.png)

## Plans

| | Free | Pro |
|---|---|---|
| Recording, timestamps, player | Yes | Yes |
| Transcription and AI summaries | 10 min and 2 summaries a day | 3 hours a day |
| Pro in [Vault Tidy](https://github.com/didrod205/vault-tidy), [Tighten](https://github.com/didrod205/tighten), [Paste Kit](https://github.com/didrod205/paste-kit) and [Mindline](https://github.com/didrod205/mindline) | | Included |
| Price | $0 | $29/year ($2.42 a month) or $4/month |

**[See Tapescript Pro](https://vault-tidy.elab-studio.com/pro?src=tapescript&from=readme)**. 30-day money-back guarantee, cancel anytime, and your key appears right after checkout. The checkout lists it as "Vault Tidy Pro": that is the same key.

If you already have a Vault Tidy Pro key, paste it in Settings → Tapescript.

## Usage

1. Open a note and click the microphone in the ribbon (or run **Tapescript: Start recording**).
2. Run **Tapescript: Insert timestamp** whenever you want to mark a moment, then type your note after it.
3. Click the square in the status bar to stop. The file is saved and already embedded in your note.
4. Click any timestamp to replay that moment.

Pro: open the audio file (or a note that embeds it) and run **Tapescript: Transcribe audio**. In the transcript note, run **Tapescript: Summarize this transcript**.

## Network use and privacy

Disclosures required by Obsidian's developer policies:

- **Payment:** transcription and summaries need a paid E:LAB Pro key after the free daily trial. Recording, timestamps and the player are free.
- **The free features make no network requests.**
- **Transcribe (Pro or free trial)** decodes the audio on your device, converts it to 16 kHz mono and sends it in 2 minute pieces to our API at `vault-tidy.elab-studio.com`, which runs on Cloudflare. Speech recognition is done by Cloudflare Workers AI (Whisper). Audio is processed and not stored.
- **Summarize (Pro or free trial)** sends the transcript text (without links) to the same API, where it is processed by Workers AI. It is not stored or used for training.
- **Free trial:** trial requests carry a random install ID that Tapescript creates on first start and keeps in its plugin data; it is not linked to you. Right before a trial transcription the plugin asks the server how much trial time is left. To enforce the daily limit the server keeps a per-day counter for that ID and for a one-way hash of your IP address; these counters hold no content and are deleted after 2 days.
- **License activation** sends your key and a device name. We keep a daily usage counter per license.
- **Pro links** open `vault-tidy.elab-studio.com/pro?src=tapescript&from=<place>` in your browser. The server counts clicks per day by plugin and link place only (no IP, no ID), then forwards you to the Tapescript Pro page. That page counts visits and plan clicks the same way, as daily totals only.

Payments are handled by Paddle.com (Merchant of Record). There is no telemetry, analytics, advertising or background request in the plugin. Full policy: https://vault-tidy.elab-studio.com/privacy/

## Install

Search for "Tapescript" in Settings → Community plugins. Or copy `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/tapescript/`.

## License

MIT. Made by [E:LAB](https://elab-studio.com). Also by us: [Vault Tidy](https://github.com/didrod205/vault-tidy), clean up tags and properties across your vault.
