# Tapescript

Voice notes and meeting recordings for Obsidian, with timestamps you can click.

Record from the status bar, drop a timestamp into your note whenever something important is said, and later click that timestamp to hear the exact moment again. It also works for audio you already have: open any recording or podcast in the player and mark moments while you listen.

![Timestamped meeting notes next to the player](docs/overview.png)

## Free features

- **Record** from the ribbon or the command palette. Pause and resume from the status bar. Recordings are saved to a folder you choose (`Recordings` by default) and embedded in the note you were writing.
- **Insert timestamp** while recording or listening. You get a normal Markdown link like `[12:41](obsidian://tapescript?...)` that opens the player at 12:41 when clicked. Give the command a hotkey and you never have to leave the keyboard.
- **Player** in the sidebar with skip back/forward, playback speed (0.75x to 2x) and a seek bar. Right-click any audio file and choose "Open in Tapescript player".
- Works on desktop and mobile. Nothing leaves your device.

## Pro features (E:LAB Pro)

- **Transcribe with timestamps.** Every paragraph of the transcript starts with a clickable timestamp, so you can jump from text to audio. No API key, nothing to install. About 30 seconds for a 4 minute recording.
- **Summarize.** One command adds a summary, the decisions that were made and a checklist of action items above the transcript.
- 3 hours of audio per day, 16 languages or auto-detect.

![Transcript with summary and action items](docs/transcript.png)

E:LAB Pro is one subscription for all E:LAB plugins: the same key unlocks Pro in Tapescript and in [Vault Tidy](https://github.com/didrod205/vault-tidy) (AI tag cleanup). $4/month or $29/year, 30-day money-back guarantee. [See plans](https://vault-tidy.elab-studio.com/#pricing). If you already have a Vault Tidy Pro key, paste it in Settings → Tapescript.

## Usage

1. Open a note and click the microphone in the ribbon (or run **Tapescript: Start recording**).
2. Run **Tapescript: Insert timestamp** whenever you want to mark a moment, then type your note after it.
3. Click the square in the status bar to stop. The file is saved and already embedded in your note.
4. Click any timestamp to replay that moment.

Pro: open the audio file (or a note that embeds it) and run **Tapescript: Transcribe audio**. In the transcript note, run **Tapescript: Summarize this transcript**.

## Network use and privacy

The free features make no network requests.

Pro features need an internet connection and a license key:

- **Transcribe** decodes the audio on your device, converts it to 16 kHz mono and sends it in 2 minute pieces to our API at `vault-tidy.elab-studio.com`, which runs on Cloudflare. Speech recognition is done by Cloudflare Workers AI (Whisper). Audio is processed and not stored.
- **Summarize** sends the transcript text (without links) to the same API, where it is processed by Workers AI. It is not stored or used for training.
- **License activation** sends your key and a device name. We keep a daily usage counter per license.

Payments are handled by Paddle.com (Merchant of Record). There is no telemetry, analytics or advertising in the plugin. Full policy: https://vault-tidy.elab-studio.com/privacy/

## Install

Search for "Tapescript" in Settings → Community plugins. Or copy `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/tapescript/`.

## License

MIT. Made by [E:LAB](https://elab-studio.com). Also by us: [Vault Tidy](https://github.com/didrod205/vault-tidy), clean up tags and properties across your vault.
