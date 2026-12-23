![Relay — Files, text and links over your Wi-Fi](docs/banner.svg)

[![Check](https://github.com/ImInsane-1337/Relay/actions/workflows/check.yml/badge.svg)](https://github.com/ImInsane-1337/Relay/actions/workflows/check.yml)
[![Windows x64](https://img.shields.io/badge/Download-Windows_x64-6045ec)](https://github.com/ImInsane-1337/Relay/releases/latest/download/Relay-win-x64.zip)
![.NET 10](https://img.shields.io/badge/.NET-10-512bd4)
[![MIT](https://img.shields.io/badge/License-MIT-168162)](LICENSE)

Run Relay on one computer. Scan the QR code on a phone, then send a photo back to your desktop. Each participant uses a browser. The host forwards data in memory and needs no external service.

![Relay showing a connected phone and two recent transfers](docs/preview.png)

## First transfer

1. [Download the Windows x64 ZIP](https://github.com/ImInsane-1337/Relay/releases/latest), extract the whole folder and start **Relay.Desktop.exe**. The runtime is included.
2. Select your Wi-Fi address in the launcher. Click **Open Relay in browser** on the host. Keep the launcher open.
3. On another device on the same trusted network, scan the QR code or open the full invitation URL. Connected tabs appear automatically. Check the four-digit label on the receiving screen.
4. Choose a device, drop one file or enter text, then press **Send**. The recipient chooses **Accept**, then **Save file**. Save before closing the dialog.

**Use a trusted private network.** HTTP and WebSocket traffic are unencrypted. Anyone with the invitation and network access can join. Device names are self-reported. Do not expose port 5278 to the internet or use Relay for secrets. Restart the host to invalidate invitations.

<details>
<summary>Watch a transfer</summary>

![Selecting a ZIP, waiting for approval, and completing a transfer](docs/demo.gif)

</details>

## Run from source

Install the .NET 10 SDK. Pick one command from the repository root.

```sh
dotnet run --project desktop
# Headless host with invitation links in the terminal
dotnet run --project src
# Same-machine testing with two browser tabs
dotnet run --project src -- --local true --port 5279
```

If a phone cannot connect, check that you selected a LAN address instead of 127.0.0.1 or a VPN interface. Guest Wi-Fi can isolate clients. Check inbound TCP 5278 on the host's private network profile.

## How it works

The Avalonia launcher embeds the ASP.NET Core host. A browser joins via a random invitation, and the server publishes the room roster. The sender waits for approval before sending 64 KiB chunks. Each acknowledgement releases the next chunk. The progress indicator and average speed follow transfer activity.

- Up to 32 tabs per room, one active transfer per tab.
- One file up to 256 MiB or a note up to 16,000 UTF-16 code units. The receiving browser needs enough memory for the whole file.
- The last ten completed transfers stay in the tab's memory. Reload to clear them. The room key stays in session storage.
- Delivery means the receiving browser acknowledged the bytes. Saving to disk is a separate action. Interrupted transfers must be restarted.

[Architecture and WebSocket protocol](docs/protocol.md) · [MIT license](LICENSE)

## Test

With Node.js 22+ and the .NET 10 SDK installed, run the browser test from the repository root.

```sh
dotnet build desktop
npm install --no-save playwright@1.66.1
npx playwright install chromium
node tests/transfer.cjs
```

The test starts a loopback host, connects desktop and mobile browser contexts, checks Unicode text in both directions, declines a transfer, retries it and compares a downloaded binary with the original.
