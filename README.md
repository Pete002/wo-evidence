# WO Evidence (v0.1.0, first test build)

An offline web app for field techs to build a **Work Order Report PDF** (report + photos + attachments)
and linked **Maintenance Work Request PDFs** on iPhone, iPad or PC, with no signal needed.

## What it does
- Report fields based on the Work Order Report form; 13 Shoalhaven site buttons + Other.
- Photos picked from the gallery or files, tagged Before / During / After / Issue found, sorted by time taken.
- Photo names: `WO12345_FITZ_2026-12-14_P01_BEFORE`; names, tags, time and GPS are printed under each
  photo and stored in a hidden index inside each PDF (`WOEvidenceIndex`) for later extraction.
- At most 25 photos and 10 MB per PDF. Photos start at 1920 px and are compressed step by step
  (never below 1600 px); otherwise the job splits into `..._Report_Part1of2.pdf` etc.
- Follow-up Work Requests (`WO12345-FU1`) and standalone requests (`WR_FITZ_2026-12-14_01`):
  scope, location and 2+ photos required, up to 10 photos; separate PDFs, linked by reference.
- Attachments: PDFs or scanned pages; inside the report when they fit, otherwise a separate file.
- Microphone button on large text boxes (needs signal on iPhone/iPad; offline use the keyboard microphone).
- Drafts and files stay on the device (IndexedDB) until sent; removed 14 days after sent/marked uploaded.
- Share all: the normal share menu (Teams, Files, Outlook). On a PC without share support, files go to Downloads.

## Files
- `index.html`, `styles.css`, `manifest.webmanifest`, `sw.js` (offline cache), `icons/`
- `js/config.js` - sites, limits, photo levels, Microsoft 365 settings (edit here)
- `js/app.js` screens, `js/pdfgen.js` PDFs, `js/images.js` photos, `js/store.js` storage, `js/send.js` sending
- `vendor/pdf-lib.min.js` - pdf-lib 1.17.1 (MIT licence), builds the PDFs
- `vendor/pdf.min.mjs`, `vendor/pdf.worker.min.mjs` - pdf.js 4.10.38 legacy build (Mozilla, Apache 2.0, see `vendor/pdfjs-LICENSE.txt`), draws PDF pages in the in-app viewer
- Both are bundled so the app works offline; users never download them separately

## Hosting
Any static web host over HTTPS (e.g. GitHub Pages for testing; Azure Static Web Apps for WaterNSW).
No server code and no data storage on the host. When files change, bump `VERSION` in `sw.js`.

## Not done yet (needs WaterNSW IT)
Automatic sending: register the app in Entra ID (single-page app, delegated `Files.ReadWrite`), set
`config.m365`, add Microsoft's MSAL sign-in library, then a Power Automate flow on the OneDrive folder
posts the Teams message (Workflows bot) and copies files to the team SharePoint library by site.
