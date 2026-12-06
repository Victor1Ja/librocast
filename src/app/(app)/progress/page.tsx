import { requireUser } from "@/lib/auth/session";
import { masteryView } from "@/lib/learning/progress-view";

const LEVELS = {
  new: { label: "New", tone: "neutral" },
  fragile: { label: "Fragile", tone: "bad" },
  progress: { label: "In progress", tone: "steady" },
  solid: { label: "Solid", tone: "ok" },
} as const;

/** What has been learned and how well it is held, per book (plan 007). */
export default async function ProgressPage() {
  const user = await requireUser();
  const concepts = await masteryView(user.id);
  const books = [...new Set(concepts.map((c) => c.book))];
  const count = (l: keyof typeof LEVELS) => concepts.filter((c) => c.level === l).length;

  return (
    <>
      <h1>Progress</h1>
      <p className="muted">
        Concepts from the chapters you finished. Each quiz answer and each tutor call moves them; the tutor starts with
        the fragile ones and deepens the solid ones.
      </p>
      <div className="row small">
        {(Object.keys(LEVELS) as (keyof typeof LEVELS)[]).map((l) => (
          <span key={l} className={`badge badge-${LEVELS[l].tone}`}>
            {LEVELS[l].label}: {count(l)}
          </span>
        ))}
      </div>
      {concepts.length === 0 && <p className="small muted">Nothing yet: finish an episode that has review questions.</p>}
      {books.map((book) => (
        <section key={book} className="card stack">
          <h2>{book}</h2>
          <div className="table-wrap">
            <table>
              <tbody>
                {concepts
                  .filter((c) => c.book === book)
                  .map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div>{c.name}</div>
                        <div className="small muted">
                          {c.chapterIndex}. {c.chapter}
                        </div>
                        {c.lastNote && <div className="small muted">Last time: {c.lastNote}</div>}
                      </td>
                      <td className="num">{c.recall === null ? "—" : `${Math.round(c.recall * 100)}%`}</td>
                      <td>
                        <span className={`badge badge-${LEVELS[c.level].tone}`}>{LEVELS[c.level].label}</span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
