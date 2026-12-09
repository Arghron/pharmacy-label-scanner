# Pharmacy 2D Label Scanner & Generator (Offline PWA)

Standalone, **100% offline** application adapted for Hospital Authority pharmacy minibox buffer stock labeling (**100 mm × 80 mm** Zebra thermal label format) with built-in **camera OCR** for pharmaceutical Batch/Lot and Expiry Date recognition and automatic **GS1 2D Barcode** generation.

---

## 1. Quick Start on PC (Windows / macOS / Linux)

1. Double-click **`start-pc.bat`** (Windows), or run in a terminal:
   ```bash
   python start-server.py --port 8080
   ```
2. Open `http://localhost:8080/index.html` in Chrome, Edge, or Firefox.
3. Click **Install App** in the browser address bar to install it as a standalone desktop app — afterwards it runs completely offline even without running the script (or via Service Worker cache).

---

## 2. Quick Start on Smartphone (Android & iOS — Offline)

1. Connect your phone and PC to the same Wi-Fi (or host the folder on any local/intranet web server) and open the **Smartphone (LAN)** URL printed by `start-server.py` (or use `--https` if you want live WebRTC viewfinder over LAN).
2. Even over plain HTTP or when offline, tapping **Take Photo / Upload** inside **Scan Box with Camera** opens your phone's native macro camera directly!
3. Once loaded once over HTTPS or `localhost` (or installed via **"Add to Home Screen"**), the Service Worker (`sw.js`) caches all OCR WASM, language packs (`eng`, `chi_tra`, `chi_sim`), and barcode libraries locally so the phone works **completely offline with airplane mode enabled**.

---

## 3. Workflow

1. **Select Drug Item:** Search by Item Code (e.g., `DAPA01`), Drug Name, Brand, Box (`A`/`B`), or Bin Location.
   - If the item doesn't have a saved GTIN yet, click **Assign Placeholder GTIN (`0200...`)** or enter a GTIN-13/14 (or manage all GTINs in **Database Manager**, password `1234`).
2. **Scan Drug Box (`Scan Box with Camera`):**
   - Choose OCR Language Pack:
     - **English / EU / Numbers (Fast)** — fastest (~1–2s), ideal for English & European QRD packs.
     - **EN + 繁體中文 (HK HA)** — for Hong Kong Hospital Authority Traditional Chinese packs (`批號`, `有效期`, `此日期前最佳`).
     - **EN + 繁/简中文 (All)** — adds Simplified Chinese (`批号`, `保质期至`).
   - Point at the Lot/Expiry area or tap **Take Photo / Upload**.
   - Use **Rotate 90°** or **Invert (White Ink)** if the box has white inkjet printing on a dark background.
   - Verify the recognized **Batch/Lot** and **Expiry (`DD/MM/YYYY`)**, then click **Apply to Label & Generate 2D Barcode**.
   - Manufacturing dates (`MFG` / `MFD` / `PROD` / `製造日期` / `(11)`) are automatically ignored. Month-only expiry dates (e.g. `08/2028`, `117.08`, `R10.08`) normalize to the exact last day of the month (`31/08/2028` → GS1 `280831`).
3. **Print on Zebra Thermal Printer (e.g., Zebra GX420d / GX420t):**
   - **Browser Print:** Click **Print Zebra Label**, choose your Zebra printer, set paper size to **100 mm × 80 mm** (10 cm × 8 cm), margins **None**, scale **100%**.
   - **Direct ZPL II:** Click **Download ZPL** or **Copy ZPL** to generate native 203 dpi Zebra ZPL II commands (`^PW800`, `^LL640`).

---

## 4. Running Automated Tests

```bash
npm test
```
