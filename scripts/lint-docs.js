#!/usr/bin/env node
// Shared doc linter (see ./AGENTS_STANDARD.md).
// Errors (exit 1): broken relative links. Warnings: missing/incomplete frontmatter.
// Scans project-memory/, docs/, tasks/ when present. Run from the workspace root.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const KNOWLEDGE_DIRS = ['project-memory', 'docs'];
const FM_KEYS = ['title', 'last_reviewed', 'description'];
let errors = 0;

const err = (f, m) => { console.error(`❌ [${path.relative(ROOT, f)}]: ${m}`); errors++; };
const warn = (f, m) => console.warn(`⚠️  [${path.relative(ROOT, f)}]: ${m}`);

function mdFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return fs.statSync(p).isDirectory() ? mdFiles(p) : p.endsWith('.md') ? [p] : [];
  });
}

function checkFrontmatter(content, file) {
  const lines = content.split('\n');
  if (lines[0].trim() !== '---') return warn(file, 'no frontmatter block');
  const end = lines.indexOf('---', 1);
  if (end === -1) return warn(file, 'frontmatter not closed');
  const fm = lines.slice(1, end).join('\n');
  FM_KEYS.filter((k) => !new RegExp(`^${k}:`, 'm').test(fm)).forEach((k) =>
    warn(file, `frontmatter missing "${k}"`));
}

function checkLinks(content, file) {
  const dir = path.dirname(file);
  const re = /\[[^\]]+\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    let url = m[1].split('#')[0];
    if (!url || /^(https?:|mailto:)/.test(url)) continue;
    if (url.startsWith('file://')) url = url.slice(7);
    const target = decodeURIComponent(path.resolve(dir, url));
    if (!fs.existsSync(target)) err(file, `broken link "${m[1]}"`);
  }
}

let count = 0;
for (const d of KNOWLEDGE_DIRS) {
  for (const f of mdFiles(path.join(ROOT, d))) {
    const c = fs.readFileSync(f, 'utf8');
    checkFrontmatter(c, f);
    checkLinks(c, f);
    count++;
  }
}
// tasks: links only
for (const f of mdFiles(path.join(ROOT, 'tasks'))) { checkLinks(fs.readFileSync(f, 'utf8'), f); count++; }

console.log(`Checked ${count} markdown files.`);
if (errors) { console.error(`❌ ${errors} link error(s).`); process.exit(1); }
console.log('✅ Links OK.');
