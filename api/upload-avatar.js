// api/upload-avatar.js
// ================================================================
// Vercel Serverless Function — Avatar Upload with Busboy + Sharp
//
// WHY THIS FILE EXISTS ON THE SERVER (NOT IN THE BROWSER)
// ─────────────────────────────────────────────────────────
// 1. BLOB_READ_WRITE_TOKEN is a secret. If it were in browser code
//    anyone could open DevTools, copy it, and upload unlimited files
//    to your Vercel Blob storage at your expense.
// 2. sharp uses native C++ bindings (libvips). Browsers cannot run
//    native binaries — this code must run on a Node.js server.
// 3. Server-side validation is the only place you can truly trust
//    file content. A browser could lie about MIME type.
//
// REQUEST EXPECTED
// ─────────────────
//   POST /api/upload-avatar
//   Content-Type: multipart/form-data  (set automatically by the browser)
//   Body field "file": the raw image file
//
// RESPONSE
// ─────────
//   200 { url: "https://..." }           — success, Blob public URL
//   400 { error: "reason" }              — bad request (wrong type, etc.)
//   405 { error: "Method not allowed" }  — not a POST
//   413 { error: "File too large" }      — exceeds 10 MB
//   415 { error: "Unsupported type" }    — not an allowed image format
//   500 { error: "Server error: ..." }   — unexpected failure
//
// PIPELINE
// ─────────
//   Browser file  →  busboy parse  →  sharp compress  →  Vercel Blob  →  URL
// ================================================================

// busboy is a streaming multipart/form-data parser.
// It processes the request as a stream, never writing temp files to disk,
// and correctly handles all edge cases in the multipart format spec:
// boundary variations, quoted strings, multi-line headers, encoding
// declarations, and partial chunks split across TCP packets.
import Busboy from "busboy";

// put() uploads a Buffer to Vercel Blob and returns { url }.
// It reads BLOB_READ_WRITE_TOKEN from the environment automatically.
import { put } from "@vercel/blob";

// sharp is a high-performance Node.js image processing library built
// on top of the C library libvips. It runs 4-5x faster than ImageMagick
// for the resize+convert operations we need.
import sharp from "sharp";

// ── Configuration ────────────────────────────────────────────────
const MAX_DIMENSION = 256; // Output avatar: max 256 × 256 px (aspect ratio preserved)
const WEBP_QUALITY = 80;   // WebP quality 0–100. 80 = visually close to lossless, ~4× smaller than JPEG
const WEBP_EFFORT = 6;     // Compression effort 0–6. 6 = smallest file, ~10% slower to encode.
const ALPHA_QUALITY = 80;  // Quality for the WebP alpha (transparency) channel
const MAX_INPUT_MB = 10;
const MAX_INPUT_BYTES = MAX_INPUT_MB * 1024 * 1024;

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/tiff",
]);

// ── Vercel route configuration ───────────────────────────────────
// bodyParser: false — Vercel must NOT pre-parse the request body.
//   If bodyParser is left enabled, Vercel consumes and discards the
//   raw stream before our code runs, leaving busboy with nothing to read.
// sizeLimit: "10mb" — Vercel enforces this at the network edge before
//   the function even starts, protecting against very large payloads.
export const config = {
  api: {
    bodyParser: false,
    sizeLimit: "10mb",
  },
};

// ================================================================
// parseBusboy — wraps busboy's event-based API in a Promise so we
// can use async/await instead of callbacks.
//
// Returns a Promise that resolves to { fileBuffer, filename, mimetype }
// or rejects with an Error if no file field is found or parsing fails.
// ================================================================
function parseBusboy(req) {
  return new Promise((resolve, reject) => {
    const bb = Busboy({
      headers: req.headers,
      limits: {
        fileSize: MAX_INPUT_BYTES, // stop buffering after limit, never load a 1 GB file into RAM
        files: 1,
        fields: 0,
      },
    });

    let fileBuffer = null;
    let filename = "avatar";
    let mimetype = "application/octet-stream";
    let fileTooLarge = false;

    // ── "file" event ─────────────────────────────────────────────
    // Fired once for each file field. We expect one field named "file"
    // (matching formData.append("file", ...) in app.js).
    bb.on("file", (fieldname, stream, info) => {
      filename = info.filename || "avatar";
      mimetype = info.mimeType || "application/octet-stream";

      const chunks = [];

      stream.on("data", (chunk) => {
        chunks.push(chunk);
      });

      // "limit" fires if busboy hit the fileSize ceiling
      stream.on("limit", () => {
        fileTooLarge = true;
        stream.resume(); // drain so the TCP socket does not stall
      });

      stream.on("end", () => {
        if (!fileTooLarge) {
          fileBuffer = Buffer.concat(chunks);
        }
      });

      stream.on("error", reject);
    });

    // ── "close" event ─────────────────────────────────────────────
    // Fired when busboy has finished parsing the entire request body.
    bb.on("close", () => {
      if (fileTooLarge) {
        reject(new RangeError("FILE_TOO_LARGE"));
        return;
      }
      if (!fileBuffer) {
        reject(new TypeError("NO_FILE_FOUND"));
        return;
      }
      resolve({ fileBuffer, filename, mimetype });
    });

    bb.on("error", reject);

    // Pipe the raw HTTP request body into busboy
    req.pipe(bb);
  });
}

// ================================================================
// handler — the main function Vercel calls for every HTTP request
// to /api/upload-avatar.
// ================================================================
export default async function handler(req, res) {
  // ── Method guard ─────────────────────────────────────────────
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  try {
    // ── Step 1: Parse the multipart body with busboy ──────────────
    let fileBuffer, filename, mimetype;

    try {
      ({ fileBuffer, filename, mimetype } = await parseBusboy(req));
    } catch (parseErr) {
      if (parseErr instanceof RangeError && parseErr.message === "FILE_TOO_LARGE") {
        return res.status(413).json({ error: `File too large. Maximum allowed size is ${MAX_INPUT_MB} MB.` });
      }
      if (parseErr instanceof TypeError && parseErr.message === "NO_FILE_FOUND") {
        return res.status(400).json({ error: 'No file received. Send the image as a form field named "file".' });
      }
      throw parseErr;
    }

    // ── Step 2: Validate MIME type ────────────────────────────────
    if (!ALLOWED_TYPES.has(mimetype)) {
      return res.status(415).json({
        error: `Unsupported file type "${mimetype}". Allowed: JPEG, PNG, GIF, WebP, BMP, TIFF.`,
      });
    }

    // ── Step 3: Compress and convert with sharp ───────────────────
    //
    // .rotate()       — apply EXIF orientation so portrait photos appear correct
    // .resize()       — shrink to fit inside 256×256, preserve aspect ratio, never enlarge
    // .webp()         — convert to WebP (~30% smaller than JPEG at equivalent quality)
    // .toBuffer()     — run in memory; nothing is written to disk
    const processedBuffer = await sharp(fileBuffer)
      .rotate()
      .resize(MAX_DIMENSION, MAX_DIMENSION, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({
        quality: WEBP_QUALITY,
        effort: WEBP_EFFORT,
        alphaQuality: ALPHA_QUALITY,
      })
      .toBuffer();

    // ── Step 4: Build a unique Blob path ──────────────────────────
    const rawBase = (filename || "avatar").replace(/\.[^.]+$/, "");
    const safeName =
      rawBase
        .replace(/\s+/g, "_")
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 60) || "avatar";

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000_000)}`;
    const blobPath = `avatars/${safeName}_${uniqueSuffix}.webp`;

    // ── Step 5: Upload to Vercel Blob ─────────────────────────────
    // put() reads BLOB_READ_WRITE_TOKEN from process.env automatically.
    // access: "public" — the URL must be reachable by any browser for <img src>.
    // addRandomSuffix: false — we already added our own unique suffix above.
    const blob = await put(blobPath, processedBuffer, {
      access: "public",
      contentType: "image/webp",
      addRandomSuffix: false,
    });

    // ── Step 6: Log and respond ───────────────────────────────────
    const inputKB = (fileBuffer.byteLength / 1024).toFixed(1);
    const outputKB = (processedBuffer.byteLength / 1024).toFixed(1);
    console.log(`[upload-avatar] ${filename} | ${inputKB} KB → ${outputKB} KB (WebP) | ${blob.url}`);

    return res.status(200).json({
      url: blob.url,
      sizeKB: Number(outputKB),
      message: "Avatar uploaded and compressed successfully.",
    });

  } catch (err) {
    // Catch-all: sharp decode failure (corrupt file), Blob network error, etc.
    console.error("[upload-avatar] Unexpected error:", err);

    const detail = process.env.NODE_ENV === "development" ? err.message : undefined;

    return res.status(500).json({
      error: "Server error while processing the upload.",
      details: detail,
    });
  }
}