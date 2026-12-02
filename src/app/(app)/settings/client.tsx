"use client";

import { useActionState, useState } from "react";
import { addDevice, revokeDevice, saveHosts } from "../../actions";

function CopyLine({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-field">
      <input type="text" readOnly value={value} onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="btn"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function AddDevice({ origin }: { origin: string }) {
  const [state, action, pending] = useActionState(addDevice, {});
  const secret = state.secret;
  const url = new URL(origin);
  return (
    <div className="stack">
      {secret && (
        <div className="secret-box">
          <strong>“{secret.label}” is ready. Copy the password now: you won&apos;t see it again.</strong>
          <label>
            Username
            <CopyLine value={secret.username} />
          </label>
          <label>
            Password
            <CopyLine value={secret.password} />
          </label>
          <label>
            URL with credentials (for apps that don&apos;t ask for a password; replace the book part with a
            book&apos;s feed path)
            <CopyLine
              value={`${url.protocol}//${encodeURIComponent(secret.username)}:${encodeURIComponent(secret.password)}@${url.host}/feeds/`}
            />
          </label>
        </div>
      )}
      <form action={action} className="row">
        <input type="text" name="label" placeholder="Device name, e.g. iPhone" style={{ maxWidth: 280 }} required />
        <button className="btn btn-primary" disabled={pending}>
          Add device
        </button>
      </form>
      {state.error && <p className="alert alert-bad">{state.error}</p>}
    </div>
  );
}

export function RevokeButton({ id, label }: { id: string; label: string }) {
  return (
    <form
      action={revokeDevice}
      onSubmit={(e) => {
        if (!confirm(`Revoke “${label}”? Podcast apps using it will stop updating.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="btn btn-danger small">Revoke</button>
    </form>
  );
}

export function HostsForm({
  profile,
}: {
  profile: { hostAName: string; hostAVoice: string; hostBName: string; hostBVoice: string };
}) {
  const [state, action, pending] = useActionState(saveHosts, {});
  return (
    <form action={action} className="stack">
      <div className="hosts">
        {(["A", "B"] as const).map((h) => (
          <div key={h} className="card stack" style={{ padding: 16 }}>
            <strong>Host {h}</strong>
            <label>
              Name
              <input type="text" name={`host${h}Name`} defaultValue={profile[`host${h}Name`]} required />
            </label>
            <label>
              ElevenLabs voice ID
              <input className="mono" type="text" name={`host${h}Voice`} defaultValue={profile[`host${h}Voice`]} required />
            </label>
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn btn-primary" disabled={pending}>
          Save hosts
        </button>
        {state.ok && <span className="small" style={{ color: "var(--ok)" }}>{state.ok}</span>}
        {state.error && <span className="alert alert-bad">{state.error}</span>}
      </div>
    </form>
  );
}
