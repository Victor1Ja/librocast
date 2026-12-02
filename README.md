# librocast

Turn DRM-free ebooks you own into a private podcast you can listen to in any podcast app.

Upload an EPUB → an LLM writes a two-host conversation for each chapter → a TTS engine voices
it with two voices → episodes appear in a password-protected RSS feed in Apple Podcasts,
AntennaPod or any other podcast app.

Built with Next.js, Postgres and S3-compatible storage. Deploys to Railway in your own
account.

> **Status:** early development. The app skeleton exists (web, worker, Postgres, bucket); no
> ebook processing yet. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Deploy

librocast runs only on [Railway](https://railway.com), in a project you own. The whole
project is defined in [.railway/railway.ts](.railway/railway.ts); the steps are in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#deployment).

## Principles

- **Self-hosted only.** You run it on your own machine with your own API keys (Anthropic,
  ElevenLabs) or fully local models (Ollama, Kokoro). There is no official hosted instance
  and there never will be.
- **Personal use only.** For books you own, for your own listening. No sharing, no public
  feeds.
- **No DRM removal.** DRM-protected files are rejected. Do not open issues or PRs about
  circumventing DRM.

These rules exist for legal reasons explained in
[project-memory/business-rules](project-memory/business-rules/overview.md).

## License

[GPL-3.0-or-later](LICENSE).
