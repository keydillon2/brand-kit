# Brand Kit

Brand Kit turns a brand PDF into a clean Markdown kit you can hand to a person or an AI agent.

You pick the PDF. Brand Kit reads it on your Mac, including columns, tables, and picture pages, and builds the same kind of kit every time. You can read and fix the writing before you save it.

## Download

Get the latest Mac app here:

https://github.com/keydillon2/brand-kit/releases/latest

That page is empty until the first release is published. There are two files. Open the Apple menu, choose About This Mac, and look at the chip:

- If it says Apple M1, M2, M3, or M4, download the file with **apple-silicon** in the name.
- If it says Intel, download the file with **intel** in the name.

## Install

1. Open the downloaded `.dmg`.
2. Drag **Brand Kit** into **Applications**.
3. macOS will warn you the first time, because this app is not signed with Apple. Either:
   - Right-click **Brand Kit**, choose **Open**, then choose **Open** again, or
   - Go to **System Settings → Privacy & Security** and click **Open Anyway**.
4. Open Brand Kit and paste your own AI key when it asks.

If Brand Kit does not open, quit any copy you started from the source code first. The installed app and a copy started with `npm run desktop` will not run at the same time.

## Your AI key

Brand Kit does not include an AI key. You bring one from OpenAI or Anthropic.

- OpenAI: https://platform.openai.com/api-keys
- Anthropic: https://console.anthropic.com/settings/keys

Paste the key into Brand Kit. It is saved in the macOS Keychain on this Mac. You can replace or remove it later from **Settings** (or the Brand Kit menu → Settings).

If the key is missing or the provider rejects it, Brand Kit says so and does not pretend the kit was finished. If a PDF has no readable text (a scan, a password, or a damaged file), Brand Kit says that too.

## What you get

After Brand Kit reads the PDF, you see the kit and can change a line. Then you save a zip. The save window opens in **Downloads**, or in the last folder you used.

The zip always has:

- **brand-kit.md**, with the same sections every time: overview, positioning, audience, voice and tone, messaging, do's and don'ts, and visual identity (colors, type, and logo).
- **summary.md**, a shorter copy meant to paste into an AI tool.
- **project-instructions.md**, ready to paste into a Claude or ChatGPT project.
- **AGENTS.md**, a short rules file for Cursor and similar tools.
- The original wording, so you can check the kit.

If a section was not in the PDF, it says so. If a page is only a picture, Brand Kit uses your AI key to read it. If a page still cannot be read, the kit names that page instead of skipping it.

## Privacy

The PDF stays on your Mac. Brand Kit reads the text on your Mac and sends that text, with your key, to the AI company you chose (OpenAI or Anthropic) so it can clean the writing. Brand Kit has no server of its own. The person who made the app does not receive your file or your key.

## For developers

```sh
git clone https://github.com/keydillon2/brand-kit.git
cd brand-kit
npm install
npm test
npm run desktop
```

`npm run dev` opens the same screen in a browser. For that, copy `.env.example` to `.env.local` and set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. Do not commit that file. The downloadable app ignores it and uses the Keychain instead.

On a Mac, `npm run desktop:dist` builds two unsigned downloads in `desktop-dist/`: one for Apple silicon and one for Intel.

To publish a download, merge to `main`, then push a version tag such as `v0.1.0`. GitHub Actions builds the Mac download and attaches it to the release. The tag should look like `v1.2.3`.

```sh
git tag v0.1.0
git push origin v0.1.0
```

Check for Updates looks at those releases. Because the app is unsigned, it cannot install an update by itself. It opens the download page instead.

## License

[MIT](./LICENSE) © Dillon Key
