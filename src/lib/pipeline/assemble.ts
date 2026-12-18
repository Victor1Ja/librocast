import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-800)}`)),
    );
  });
}

export interface EpisodeTags {
  title: string;
  album: string;
  artist: string | null;
  track: number;
}

export interface AssembledEpisode {
  data: Uint8Array;
  durationS: number;
  /** Where each input segment starts in the finished episode, for the transcript. */
  segmentStartsS: number[];
  segmentDurationsS: number[];
}

// Theme alone before the hosts start and after they finish, like a show's intro and outro.
export const INTRO_S = 6;
export const OUTRO_S = 8;

/**
 * Starts and lengths of the segments once joined, shifted by the intro. MP3 frame padding makes
 * the probed lengths add up to slightly more or less than the joined speech, so they are
 * scaled to it and line times do not drift towards the end.
 */
export function segmentTimeline(durations: number[], speechS: number, offsetS: number) {
  const total = durations.reduce((a, b) => a + b, 0);
  const scale = total > 0 ? speechS / total : 1;
  const starts: number[] = [];
  let at = offsetS;
  for (const d of durations) {
    starts.push(at);
    at += d * scale;
  }
  return { starts, durations: durations.map((d) => d * scale) };
}

/** Lengths of already voiced segments, to time the transcript of an episode made before transcripts. */
export async function segmentDurations(segments: Uint8Array[]): Promise<number[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "librocast-"));
  try {
    const out: number[] = [];
    for (const [i, segment] of segments.entries()) {
      const file = path.join(dir, `${i}.mp3`);
      await writeFile(file, segment);
      out.push(await durationOf(file));
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
// Single-pass loudnorm can overshoot its true-peak target (measured −0.8 dBFS); MP3 encoding adds more.
const LIMITER = "alimiter=limit=0.79:level=false";

/**
 * Joins dialogue and sound-effect segments into one loudness-normalized stereo MP3 with ID3
 * tags and cover art. With a theme, it plays over the intro and outro and is ducked under
 * the voices (sidechain compression keyed on the speech).
 */
export async function assembleEpisode(
  segments: Uint8Array[],
  tags: EpisodeTags,
  cover: { data: Uint8Array; contentType: string } | null,
  theme: Uint8Array | null = null,
): Promise<AssembledEpisode> {
  const dir = await mkdtemp(path.join(tmpdir(), "librocast-"));
  try {
    const list: string[] = [];
    const lengths: number[] = [];
    for (const [i, segment] of segments.entries()) {
      const file = path.join(dir, `${String(i).padStart(4, "0")}.mp3`);
      await writeFile(file, segment);
      list.push(`file '${file}'`);
      lengths.push(await durationOf(file));
    }
    const listFile = path.join(dir, "list.txt");
    await writeFile(listFile, list.join("\n"));
    // Lossless intermediate so the speech is only encoded once, at the end.
    const speech = path.join(dir, "speech.wav");
    await run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile,
      "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", speech,
    ]);
    const speechS = await durationOf(speech);

    const out = path.join(dir, "episode.mp3");
    const args = ["-hide_banner", "-loglevel", "error", "-i", speech];
    let filter: string;
    if (theme) {
      const themeFile = path.join(dir, "theme.mp3");
      await writeFile(themeFile, theme);
      const total = INTRO_S + speechS + OUTRO_S;
      args.push("-stream_loop", "-1", "-i", themeFile);
      filter = [
        `[0:a]adelay=${INTRO_S * 1000}:all=1,apad=pad_dur=${OUTRO_S},asplit=2[voice][key]`,
        `[1:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(2)},volume=0.5,` +
          `afade=t=in:d=1.5,afade=t=out:st=${(total - 4).toFixed(2)}:d=4[bed]`,
        // Measured with test audio: about 18 dB under the voice, 12 dB below the intro level.
        "[bed][key]sidechaincompress=threshold=0.02:ratio=3:attack=20:release=1200[ducked]",
        "[voice][ducked]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11," + LIMITER + "[mix]",
      ].join(";");
    } else {
      filter = `[0:a]loudnorm=I=-16:TP=-1.5:LRA=11,${LIMITER}[mix]`;
    }
    const coverIndex = theme ? 2 : 1;
    if (cover) {
      const coverFile = path.join(dir, cover.contentType === "image/png" ? "cover.png" : "cover.jpg");
      await writeFile(coverFile, cover.data);
      args.push("-i", coverFile);
    }
    args.push("-filter_complex", filter, "-map", "[mix]");
    if (cover) args.push("-map", `${coverIndex}:v`, "-c:v", "copy", "-disposition:v", "attached_pic");
    args.push(
      "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k",
      "-id3v2_version", "3",
      "-metadata", `title=${tags.title}`,
      "-metadata", `album=${tags.album}`,
      "-metadata", `artist=${tags.artist ?? "librocast"}`,
      "-metadata", `track=${tags.track}`,
      "-metadata", "comment=AI-generated audio (librocast)",
      out,
    );
    await run("ffmpeg", args);

    const timeline = segmentTimeline(lengths, speechS, theme ? INTRO_S : 0);
    return {
      data: new Uint8Array(await readFile(out)),
      durationS: Math.round(await durationOf(out)),
      segmentStartsS: timeline.starts,
      segmentDurationsS: timeline.durations,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * The silences in a voiced segment, in seconds from its start. Hosts leave a short silence
 * between turns, so these mark where lines change when the timings were not stored.
 */
export async function pausesIn(segment: Uint8Array): Promise<{ start: number; end: number }[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "librocast-"));
  try {
    const file = path.join(dir, "segment.mp3");
    await writeFile(file, segment);
    const log = await runStderr("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "silencedetect=noise=-35dB:d=0.18", "-f", "null", "-"]);
    const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
    const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
    return starts.flatMap((start, i) => (ends[i] === undefined ? [] : [{ start, end: ends[i] }]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** silencedetect reports on stderr. */
function runStderr(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-800)}`))));
  });
}

async function durationOf(file: string): Promise<number> {
  const probe = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(probe.trim());
}
