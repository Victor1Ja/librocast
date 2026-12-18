// Deterministic keys let every pipeline stage check for its output before re-running.
export const keys = {
  source: (bookId: string) => `books/${bookId}/source`,
  cover: (bookId: string, ext: string) => `books/${bookId}/cover.${ext}`,
  chapterText: (bookId: string, n: number) => `books/${bookId}/chapters/${n}/text.txt`,
  script: (bookId: string, n: number, promptVersion: string, version: number) =>
    version === 1
      ? `books/${bookId}/chapters/${n}/script.v${promptVersion}.json`
      : `books/${bookId}/chapters/${n}/script.v${promptVersion}.e${version}.json`,
  segment: (sha256: string) => `segments/${sha256}.mp3`,
  // When each line of a voiced segment is spoken; absent for segments voiced before transcripts.
  segmentTimings: (sha256: string) => `segments/${sha256}.timings.json`,
  quiz: (bookId: string, n: number, promptVersion: string) => `books/${bookId}/chapters/${n}/quiz.v${promptVersion}.json`,
  voiceNote: (userId: string, noteId: string) => `notes/${userId}/${noteId}.m4a`,
  theme: (bookId: string) => `books/${bookId}/music/theme.mp3`,
  episode: (bookId: string, n: number, version: number) =>
    version === 1 ? `books/${bookId}/episodes/${n}.mp3` : `books/${bookId}/episodes/${n}.v${version}.mp3`,
  transcript: (bookId: string, n: number, version: number) =>
    version === 1 ? `books/${bookId}/episodes/${n}.transcript.json` : `books/${bookId}/episodes/${n}.v${version}.transcript.json`,
  bookPrefix: (bookId: string) => `books/${bookId}/`,
};
