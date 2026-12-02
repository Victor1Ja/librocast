"use client";

import { useRef, useState } from "react";

/** Drop zone with real upload progress (fetch cannot report upload progress, XHR can). */
export function UploadForm({ maxMb }: { maxMb: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  function upload(file: File) {
    setError("");
    if (!/\.(epub|pdf)$/i.test(file.name)) return setError("Choose an EPUB or PDF file.");
    if (file.size > maxMb * 1024 * 1024) return setError(`The file is larger than ${maxMb} MB.`);
    setName(file.name);
    setProgress(0);
    const body = new FormData();
    body.append("book", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/books");
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(e.loaded / e.total);
    // The route answers with a redirect to the book page (or back here with an error).
    xhr.onload = () => window.location.assign(xhr.responseURL || "/");
    xhr.onerror = () => {
      setProgress(null);
      setError("Upload failed. Check your connection and try again.");
    };
    xhr.send(body);
  }

  if (progress !== null) {
    return (
      <div className="card stack">
        <p>
          <strong>{name}</strong>
        </p>
        <div className="progress" aria-label="Upload progress">
          <div style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <p className="small muted">{progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : "Extracting chapters…"}</p>
      </div>
    );
  }

  return (
    <div
      className={`dropzone${over ? " over" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) upload(file);
      }}
    >
      <strong>Drop an EPUB or PDF here, or choose a file</strong>
      <span className="small muted">
        Up to {maxMb} MB · Only books you own, DRM-free. Scanned PDFs are not supported.
      </span>
      {error && <span className="alert alert-bad">{error}</span>}
      <input
        ref={input}
        type="file"
        accept=".epub,.pdf,application/epub+zip,application/pdf"
        hidden
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
    </div>
  );
}
