import { strToU8, zipSync } from "fflate";

const para = (n: number, word: string) => `<p>${`${word} `.repeat(n).trim()}.</p>`;

export function makeEpub(extra: Record<string, string> = {}): Uint8Array {
  const xhtml = (title: string, body: string) =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${body}</body></html>`;
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
    "OEBPS/content.opf": strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Test &amp; Book</dc:title><dc:creator>Ada Writer</dc:creator><dc:language>es</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c0" href="copyright.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1b" href="text/ch1b.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>
  </manifest>
  <spine><itemref idref="c0"/><itemref idref="c1"/><itemref idref="c1b"/><itemref idref="c2"/></spine>
</package>`),
    "OEBPS/nav.xhtml": strToU8(
      xhtml(
        "Contents",
        `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol><li><a href="text/ch1.xhtml#start">The <em>First</em> Chapter</a></li><li><a href="text/ch2.xhtml">Second</a></li></ol></nav>`,
      ),
    ),
    "OEBPS/copyright.xhtml": strToU8(xhtml("c", "<p>Copyright 2026.</p>")),
    "OEBPS/text/ch1.xhtml": strToU8(xhtml("1", `<h1>One</h1>${para(300, "alpha")}`)),
    "OEBPS/text/ch1b.xhtml": strToU8(xhtml("1b", para(200, "beta"))),
    "OEBPS/text/ch2.xhtml": strToU8(xhtml("2", `<h1>Two</h1>${para(300, "gamma")}`)),
    "OEBPS/cover.jpg": new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

/** Builds a small valid PDF with one text line per page and optional bookmarks. */
export function makePdf(pages: string[], outline: { title: string; page: number }[] = []): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) - 1 + 1;
  const catalog = add("");
  const pagesObj = add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds: number[] = [];
  for (const text of pages) {
    // Real PDFs wrap text; one very long Tj line is clipped by pdf.js.
    const lines = text.split("\n").flatMap((l) => l.match(/.{1,80}(\s|$)/g) ?? [""]);
    const ops = lines.map((l, i) => `BT /F1 10 Tf 40 ${780 - i * 14} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
    const content = add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`);
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  }
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let outlineRef = "";
  if (outline.length) {
    const root = add("");
    const itemIds = outline.map(() => add(""));
    outline.forEach((entry, i) => {
      const links = [
        i > 0 ? `/Prev ${itemIds[i - 1]} 0 R` : "",
        i < itemIds.length - 1 ? `/Next ${itemIds[i + 1]} 0 R` : "",
      ].join(" ");
      objects[itemIds[i] - 1] =
        `<< /Title (${entry.title}) /Parent ${root} 0 R ${links} /Dest [${pageIds[entry.page]} 0 R /Fit] >>`;
    });
    objects[root - 1] =
      `<< /Type /Outlines /First ${itemIds[0]} 0 R /Last ${itemIds[itemIds.length - 1]} 0 R /Count ${itemIds.length} >>`;
    outlineRef = ` /Outlines ${root} 0 R`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R${outlineRef} >>`;

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info << /Title (Paper Title) /Author (Bo Author) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}

export const longLine = (word: string, chars: number) => `${word} `.repeat(Math.ceil(chars / (word.length + 1))).trim();
