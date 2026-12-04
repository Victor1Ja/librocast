/** Combined feed of every book in rotation, so a podcast app can show a single show. */
export const QUEUE_FEED_SLUG = "my-queue";

export interface FeedBook {
  title: string;
  author: string | null;
  language: string | null;
  coverUrl: string | null;
  feedUrl: string;
}

export interface FeedEpisode {
  id: string;
  index: number;
  title: string;
  audioUrl: string;
  bytes: number;
  durationS: number;
  publishedAt: Date;
  description: string | null;
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

const AI_NOTICE = "AI-generated audio: two synthetic voices discuss this chapter. Private feed for personal use.";

/** RSS 2.0 with the iTunes namespace; itunes:block keeps the private feed out of directories. */
export function renderFeed(book: FeedBook, episodes: FeedEpisode[]): string {
  const e = escapeXml;
  const items = episodes
    .map(
      (ep) => `    <item>
      <title>${e(ep.title)}</title>
      <description>${e(ep.description ? `${ep.description}\n\n${AI_NOTICE}` : AI_NOTICE)}</description>
      <guid isPermaLink="false">librocast-${ep.id}</guid>
      <pubDate>${ep.publishedAt.toUTCString()}</pubDate>
      <enclosure url="${e(ep.audioUrl)}" length="${ep.bytes}" type="audio/mpeg"/>
      <itunes:episode>${ep.index}</itunes:episode>
      <itunes:episodeType>full</itunes:episodeType>
      <itunes:duration>${duration(ep.durationS)}</itunes:duration>
      <itunes:explicit>false</itunes:explicit>
    </item>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${e(book.title)}</title>
    <link>${e(book.feedUrl)}</link>
    <atom:link href="${e(book.feedUrl)}" rel="self" type="application/rss+xml"/>
    <description>${e(`${book.title}${book.author ? ` by ${book.author}` : ""}. ${AI_NOTICE}`)}</description>
    <language>${e(book.language ?? "en")}</language>
    <itunes:author>${e(book.author ?? "librocast")}</itunes:author>
    <itunes:type>serial</itunes:type>
    <itunes:block>Yes</itunes:block>
    <itunes:explicit>false</itunes:explicit>
${book.coverUrl ? `    <itunes:image href="${e(book.coverUrl)}"/>\n` : ""}${items}
  </channel>
</rss>
`;
}
