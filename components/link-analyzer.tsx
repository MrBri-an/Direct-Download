"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  copyMediaLink,
  initialResolverState,
  isInputInvalid,
  ResolverRequestManager,
  type ResolverViewState,
} from "@/lib/client/resolve-workflow";
import { formatFileSize, formatMediaType } from "@/lib/client/resolve-response";

const idleMessage = "Enter an official NASA video or audio details link.";

function statusMessage(state: ResolverViewState): string {
  switch (state.status) {
    case "idle": return idleMessage;
    case "submitting": return "Checking this NASA link securely…";
    case "success": return "NASA media options are ready.";
    case "error":
    case "local_error":
    case "offline":
    case "network_error": return state.message;
  }
}

function isErrorState(state: ResolverViewState): boolean {
  return state.status === "error" || state.status === "local_error" || state.status === "offline" || state.status === "network_error";
}

export function LinkAnalyzer() {
  const [url, setUrl] = useState("");
  const [state, setState] = useState<ResolverViewState>(initialResolverState);
  const [isPasting, setIsPasting] = useState(false);
  const [clipboardStatus, setClipboardStatus] = useState<Readonly<{ index: number; message: string }> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const managerRef = useRef<ResolverRequestManager | null>(null);
  if (managerRef.current === null) managerRef.current = new ResolverRequestManager();

  useEffect(() => () => managerRef.current?.cancel(), []);

  useEffect(() => {
    if (state.status === "success" || state.status === "error" || state.status === "offline" || state.status === "network_error") {
      resultRef.current?.focus();
    }
  }, [state]);

  function updateUrl(value: string) {
    setUrl(value);
    setClipboardStatus(null);
    if (state.status !== "submitting" && state.status !== "idle") setState(initialResolverState);
  }

  async function pasteFromClipboard() {
    if (!navigator.clipboard?.readText) {
      setState({ status: "local_error", message: "Clipboard access is unavailable. Paste the link manually." });
      inputRef.current?.focus();
      return;
    }
    setIsPasting(true);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) setState({ status: "local_error", message: "Your clipboard does not contain a link." });
      else updateUrl(text.trim());
    } catch {
      setState({ status: "local_error", message: "Clipboard permission was not granted. Paste the link manually." });
      inputRef.current?.focus();
    } finally {
      setIsPasting(false);
    }
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (state.status === "submitting") return;
    setClipboardStatus(null);
    await managerRef.current?.submit(url, (nextState) => {
      setState(nextState);
      if (nextState.status === "local_error") inputRef.current?.focus();
    });
  }

  function reset() {
    managerRef.current?.cancel();
    setUrl("");
    setState(initialResolverState);
    setClipboardStatus(null);
    inputRef.current?.focus();
  }

  async function copyLink(index: number, mediaUrl: string) {
    if (!navigator.clipboard?.writeText) {
      setClipboardStatus({ index, message: "Clipboard access is unavailable." });
      return;
    }
    const copied = await copyMediaLink(mediaUrl, navigator.clipboard);
    setClipboardStatus({
      index,
      message: copied === "copied" ? "Link copied." : "Clipboard permission was denied.",
    });
  }

  const submitting = state.status === "submitting";
  const error = isErrorState(state);
  const inputInvalid = isInputInvalid(state);
  const tone = error ? "error" : state.status === "success" ? "success" : "idle";

  return (
    <section className="analyzer-card" aria-labelledby="analyzer-title">
      <div className="card-heading">
        <div>
          <p className="step-label">NASA resolver</p>
          <h2 id="analyzer-title">Add a NASA media link</h2>
        </div>
        <span className="secure-label"><span aria-hidden="true">●</span> Stateless check</span>
      </div>

      <form onSubmit={submit} noValidate aria-busy={submitting}>
        <label htmlFor="media-url">NASA details URL</label>
        <div className={`input-group ${error ? "has-error" : ""}`}>
          <input
            ref={inputRef}
            id="media-url"
            name="media-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://images.nasa.gov/details/NASA_ID"
            value={url}
            onChange={(event) => updateUrl(event.target.value)}
            aria-describedby="url-hint form-status"
            aria-invalid={inputInvalid}
            disabled={submitting}
          />
          <button className="paste-button focus-ring" type="button" onClick={pasteFromClipboard} disabled={isPasting || submitting}>
            {isPasting ? "Pasting…" : "Paste"}
          </button>
        </div>
        <p id="url-hint" className="field-hint">Only official images.nasa.gov details links are supported.</p>

        <button className="analyze-button focus-ring" type="submit" disabled={isPasting || submitting}>
          {submitting ? "Checking NASA…" : "Find media options"} <span aria-hidden="true">→</span>
        </button>

        <div
          id="form-status"
          ref={resultRef}
          tabIndex={-1}
          className={`status status-${tone} focus-ring`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <span aria-hidden="true">{error ? "!" : state.status === "success" ? "✓" : "i"}</span>
          <p>{statusMessage(state)}</p>
        </div>
      </form>

      {state.status === "success" && (
        <section className="resolver-results" aria-labelledby="results-title">
          <div className="result-heading">
            <div>
              <p className="step-label">Source: NASA</p>
              <h3 id="results-title">{state.result.title ?? "NASA media"}</h3>
            </div>
            <button className="secondary-button focus-ring" type="button" onClick={reset}>Clear</button>
          </div>

          <div className="variant-list">
            {state.result.variants.map((variant, index) => {
              const size = formatFileSize(variant.fileSize);
              return (
                <article className="variant-card" key={variant.url}>
                  <div>
                    <h4>{variant.label}</h4>
                    <p>{formatMediaType(variant.mediaType)}{size ? ` · ${size}` : ""}</p>
                  </div>
                  <div className="result-actions">
                    <a
                      className="source-link focus-ring"
                      href={variant.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                    >
                      Download or open from NASA (opens in a new tab)
                    </a>
                    <button className="secondary-button focus-ring" type="button" onClick={() => copyLink(index, variant.url)}>
                      Copy link
                    </button>
                  </div>
                  {clipboardStatus?.index === index && <p className="clipboard-status" role="status">{clipboardStatus.message}</p>}
                </article>
              );
            })}
          </div>
          <p className="download-note">Your browser and NASA determine whether the file downloads immediately or opens for saving.</p>
          <p className="download-note">If the file opens on mobile, use your browser’s Share, Save, or Download option.</p>
        </section>
      )}

      {(state.status === "error" || state.status === "offline" || state.status === "network_error") && (
        <div className="retry-actions">
          <button className="secondary-button focus-ring" type="button" onClick={() => submit()} disabled={submitting}>Retry</button>
          <button className="secondary-button focus-ring" type="button" onClick={reset}>Clear</button>
        </div>
      )}
    </section>
  );
}
