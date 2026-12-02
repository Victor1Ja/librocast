import { and, desc, eq, isNull } from "drizzle-orm";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { feedCredentials } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { defaultVoiceProfile } from "@/lib/voices";
import { AddDevice, HostsForm, RevokeButton } from "./client";

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never");

export default async function SettingsPage() {
  const user = await requireUser();
  const devices = await getDb()
    .select()
    .from(feedCredentials)
    .where(and(eq(feedCredentials.userId, user.id), isNull(feedCredentials.revokedAt)))
    .orderBy(desc(feedCredentials.createdAt));
  const profile = await defaultVoiceProfile();

  return (
    <>
      <h1>Settings</h1>

      <section className="card stack">
        <h2>Podcast app devices</h2>
        <p className="small muted">
          Each phone or app gets its own username and password for your feeds, so you can revoke one without
          touching the others.
        </p>
        {devices.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Username</th>
                  <th className="hide-sm">Created</th>
                  <th>Last used</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>{d.label}</td>
                    <td className="mono">{d.username}</td>
                    <td className="hide-sm muted">{date(d.createdAt)}</td>
                    <td className="muted">{date(d.lastUsedAt)}</td>
                    <td className="num">
                      <RevokeButton id={d.id} label={d.label} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddDevice origin={env().LIBROCAST_BASE_URL} />
      </section>

      <section className="card stack">
        <h2>Hosts</h2>
        <p className="small muted">
          The two voices that discuss each chapter. Voice IDs come from your{" "}
          <a href="https://elevenlabs.io/app/voice-library" target="_blank" rel="noreferrer">
            ElevenLabs voice library
          </a>{" "}
          (Voice → ⋯ → Copy voice ID). Only use voices you have the right to use.
        </p>
        <HostsForm profile={profile} />
      </section>
    </>
  );
}
