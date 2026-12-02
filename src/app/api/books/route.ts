import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { books } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { enqueueIngest } from "@/lib/jobs/queue";
import { detectFormat, RejectedFileError } from "@/lib/pipeline/types";
import { keys } from "@/lib/storage/keys";
import { putObject } from "@/lib/storage/s3";

// Built from the public origin: behind Railway's proxy request.url may carry the internal host.
const back = (_request: Request, path: string, error?: string) =>
  Response.redirect(
    new URL(error ? `${path}?error=${encodeURIComponent(error)}` : path, env().LIBROCAST_BASE_URL),
    303,
  );

/** Upload from the library page form. The SameSite=Lax session cookie keeps cross-site posts out. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return back(request, "/login");

  const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes + 64 * 1024) {
    return back(request, "/", `The file is larger than ${env().MAX_UPLOAD_MB} MB.`);
  }
  const file = (await request.formData()).get("book");
  if (!(file instanceof File) || file.size === 0) return back(request, "/", "Choose an EPUB or PDF file.");
  if (file.size > maxBytes) return back(request, "/", `The file is larger than ${env().MAX_UPLOAD_MB} MB.`);

  const data = new Uint8Array(await file.arrayBuffer());
  try {
    detectFormat(data);
  } catch (error) {
    if (error instanceof RejectedFileError) return back(request, "/", error.message);
    throw error;
  }

  const sha = createHash("sha256").update(data).digest("hex");
  const db = getDb();
  const [existing] = await db
    .select({ id: books.id })
    .from(books)
    .where(and(eq(books.userId, user.id), eq(books.sourceSha256, sha)));
  if (existing) return back(request, `/books/${existing.id}`);

  const [book] = await db
    .insert(books)
    .values({
      userId: user.id,
      slug: `upload-${sha.slice(0, 12)}`,
      title: file.name.replace(/\.(epub|pdf)$/i, ""),
      sourceSha256: sha,
    })
    .returning({ id: books.id });
  await putObject(keys.source(book.id), data, file.type || "application/octet-stream");
  await enqueueIngest(book.id);
  return back(request, `/books/${book.id}`);
}
