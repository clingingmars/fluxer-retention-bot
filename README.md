# Fluxer Retention Bot

Self-hosted [Fluxer](https://fluxer.app) bot that deletes messages older than a **per-channel** retention window.

Fluxer has no built-in channel TTL. This bot fills that gap for channels you explicitly enroll.

## Features

- Per-channel retention (`7d`, `30d`, `12h`, …) for text, voice, and stage (Fluxer in-channel chat), announcement, thread, forum, and media channels
- Skips pinned messages by default (configurable per channel with `!retain pins`)
- Never purges pinned forum/media posts (so retention cannot close threads moderators pinned)
- Never deletes a forum/media thread’s starter message (that would close the whole post)
- Keeps whole messages that have document / spreadsheet / presentation / archive attachments (pdf, doc/docx, odt, rtf, txt, xls/xlsx, csv, ods, ppt/pptx, odp, zip, 7z, rar, tar, gz)
- Automatic single-message delete fallback if bulk-delete fails (e.g. older messages)
- Scheduled scans + manual `dry` / `run`
- **Global `DRY_RUN`** so first deploys delete nothing until you opt in
- Manager-role gated policy changes

## Requirements

- Node.js **22.13+** (or Docker)
- Fluxer application + bot token on **your** instance
- Bot invited with **Manage Messages** (+ read history) on target channels

## Quick start (Docker)

```bash
cp .env.example .env
# set FLUXER_INSTANCE_URL (and leave DRY_RUN=true until you have verified a dry-run)
mkdir -p secrets && chmod 700 secrets
printf '%s' 'YOUR_BOT_TOKEN' > secrets/fluxer_bot_token && chmod 600 secrets/fluxer_bot_token
cp data/channels.example.json data/channels.json   # optional; or use commands
docker compose up -d --build
docker compose logs -f retention-bot
```

*(Alternatively, if not using Docker secrets, set `FLUXER_BOT_TOKEN` directly in `.env` and remove the `secrets:` block from `compose.yaml`.)*

In Fluxer:

```
!retain help
!retain add #ephemeral-chat 7d
!retain pins #ephemeral-chat keep
!retain dry
!retain list
```

When dry-run counts look right, set `DRY_RUN=false` in `.env` and restart **this** service only.

## Commands

| Command | Description |
|---|---|
| `!retain help` | Help |
| `!retain add #ch 30d` | Enroll channel (text, voice, stage, announcement, thread, forum, or media) |
| `!retain set #ch 7d` | Change window |
| `!retain pins #ch keep\|delete` | Keep or delete pinned messages in a channel |
| `!retain remove #ch` | Unenroll |
| `!retain enable` / `disable` | Pause one channel |
| `!retain list` / `status` | Policies + last scan |
| `!retain dry [#ch]` | Count only |
| `!retain run [#ch]` | Purge (respects `DRY_RUN`) |
| `!retain run [#ch] --live` | Purge for real even when `DRY_RUN=true` |

Alias command names: `retention`, `janitor` (same prefix).

## Configuration

See `.env.example`. Important:

| Variable | Purpose |
|---|---|
| `FLUXER_INSTANCE_URL` | Your Fluxer origin (required) |
| `FLUXER_BOT_TOKEN` | Bot token (or provide via `secrets/fluxer_bot_token`) |
| `DRY_RUN` | `true` = never delete (default) |
| `DEFAULT_RETAIN` | Default retention window (default `30d`) |
| `SCAN_INTERVAL_MS` | How often to scan (default 1h) |
| `MANAGER_ROLE_NAMES` | Who can change policy / force purge |
| `MAX_DELETE_PER_CHANNEL` | Cap per scan (default 2000) |
| `KEEP_PROTECTED_ATTACHMENTS` | `true` (default) = never delete messages with protected file types |

Policies live in `data/channels.json` (created by commands).

## Safety notes

- Start in dry-run. Retention deletes are permanent.
- Prefer service-scoped restarts: `docker compose up -d --build retention-bot`.

## License

MIT
