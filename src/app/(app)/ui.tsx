const LABELS: Record<string, { label: string; tone: "info" | "ok" | "bad" | "neutral" }> = {
  uploaded: { label: "Reading file…", tone: "info" },
  rejected: { label: "Rejected", tone: "bad" },
  extracted: { label: "Not generated", tone: "neutral" },
  awaiting_approval: { label: "Ready", tone: "neutral" },
  processing: { label: "Generating", tone: "info" },
  queued: { label: "Queued", tone: "neutral" },
  scripting: { label: "Writing script · 1/3", tone: "info" },
  synthesizing: { label: "Voicing · 2/3", tone: "info" },
  assembling: { label: "Mixing · 3/3", tone: "info" },
  published: { label: "Published", tone: "ok" },
  failed: { label: "Failed", tone: "bad" },
};

export function StatusBadge({ status }: { status: string }) {
  const { label, tone } = LABELS[status] ?? { label: status, tone: "neutral" };
  return <span className={`badge badge-${tone}`}>{label}</span>;
}

export function Cover({ bookId, coverKey, title }: { bookId: string; coverKey: string | null; title: string }) {
  if (!coverKey) return <div className="cover cover-fallback">{title}</div>;
  // eslint-disable-next-line @next/next/no-img-element -- private, auth-gated redirect; next/image cannot optimize it
  return <img className="cover" src={`/covers/${bookId}.${coverKey.split(".").pop()}`} alt="" />;
}

export function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

export function minutes(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}
