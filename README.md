# FileWise

**Duplicate File Finder and Organizer: Uses Hashing to Free Up Storage**

FileWise is a browser-only academic project. It uses the Browser File API and Web Crypto API to hash real file contents with SHA-256; files are not uploaded to a server.

## Run locally

1. Open a terminal in this folder.
2. Start a local web server, for example:

   ```sh
   python -m http.server 8000
   ```

3. Visit `http://localhost:8000` in a recent browser.

The Web Crypto API requires a secure context, such as `localhost` or HTTPS. Chart.js, JSZip, and jsPDF are loaded from jsDelivr; connect to the internet to use charts, ZIP downloads, and PDF report downloads. File scanning and hashing themselves are local.

## Use

- Choose files, drag files onto the scan page, or choose a folder in a browser that supports the File System Access API.
- Start the scan. Files with a size that occurs only once are marked unique without reading their content; files in same-size candidate groups are hashed and grouped only when their full SHA-256 hashes match. Opening Hash Analyzer generates full fingerprints for size-unique files on demand.
- Review results in Duplicate Finder, Hash Analyzer, File Organizer, Storage Analyzer, and Large File Finder.
- Use **Try real sample files** on the dashboard for locally generated text files, including two identical-content samples.
- Preview supported image, text, PDF, audio, and video files. Preview capability depends on the browser and file type.
- Download selected files as a ZIP from the cleanup workflow. Direct deletion is available only for folder-access scans in compatible browsers and only after explicit confirmation and a granted write permission. FileWise never deletes automatically.

## Safety and scope

- Individual files larger than **128 MiB** are not hashed because `SubtleCrypto.digest()` requires the whole file buffer in memory and does not provide incremental hashing. A file unique by size can still be counted as a unique candidate without reading its contents; its fingerprint remains unavailable if it exceeds the limit.
- Potential savings are estimates from extra copies; they are distinct from actual storage freed. The report counts freed space only after a permitted delete operation succeeds.
- Browser file APIs do not provide a universal recovery area. Back up important files and download a ZIP before cleanup.
- Activity and scan state exist only in the current page session; reloading the page clears them.
- Similar-name checks are deliberately separate from exact duplicate detection. Only SHA-256 matches count as exact duplicates.
