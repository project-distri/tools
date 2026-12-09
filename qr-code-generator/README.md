# Static QR Code Generator (Never Expires)

Create customizable SVG and PNG QR codes with built-in optional UTM tagging for conference slides, print flyers, videos, and packaging—without redirect servers or expiring trials.

## Features

- **Direct Static QR Encoding**: Uses `qr-code-styling` to encode your exact destination URL directly into the QR matrix so codes never expire.
- **Built-In Optional UTMs**: Toggle UTM tracking on with quick presets (`Conference Slide`, `Print Flyer`, `YouTube / Video`, `Booth / Packaging`) while preserving existing query parameters and `#hash` fragments.
- **Custom Styling & Scannability Guardrails**: Choose dot styles, corner frames, foreground gradients, center logos (PNG/SVG/JPG/WebP with automatic high error correction), quiet margins, and real-time contrast checks.
- **Context Previews & Crisp Exports**: Preview inside `QR Code`, `Slide Deck`, and `Print Card` mockups and export crisp **SVG** or **PNG** (`512px`, `1024px`, `2048px`).

## Development

```bash
npm install
npm run dev
```

## Build & Tests

```bash
npm test
npm run build
```
