#!/usr/bin/env node
/**
 * validate-content.mjs — structural + vocalisation checks for all lessons.
 *
 *   node scripts/validate-content.mjs
 *
 * Structure
 *   - every "ready" lesson in content/syllabus.json has a content file and a
 *     default-locale file; every planned lesson has a title + summary
 *   - every section has 4–5 examples; every example has Arabic, a
 *     transliteration, a translation and a grammar note
 *   - table rows in content and locale files line up
 *   - other locales: missing keys are reported as warnings (fallback is used)
 *
 * Vocalisation linter (applies to examples, Arabic table cells AND every
 * Arabic run embedded in the English prose):
 *   - every consonant carries a mark, except: alif / alif waṣla / alif
 *     maqṣūra; wāw or yāʾ used as a long vowel (after ḍamma / kasra); the lām
 *     of the article before a sun letter (next letter has shadda)
 *   - no contradictory marks (two vowels, vowel + sukūn) on one letter
 *   - shadda must be accompanied by a vowel or tanwīn
 *   - tanwīn only on the last letter (or before a final alif / alif maqṣūra)
 *   Isolated letters and letter shapes written with tatweel (ـبـ) are exempt.
 *
 * Exit code 1 if any error is found.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);
const readJSON = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

// ---------------------------------------------------------------- linter
const FATHA = 'َ', DAMMA = 'ُ', KASRA = 'ِ', SHADDA = 'ّ', SUKUN = 'ْ';
const TANWIN = ['ً', 'ٌ', 'ٍ'];
const VOWELS = [FATHA, DAMMA, KASRA, ...TANWIN];
const DAGGER = 'ٰ', MADDA = 'ٓ';
const IS_MARK = /[ً-ٰٟ]/;
const IS_LETTER = /[ء-يٱ]/;
const FREE = new Set(['ا', 'ٱ', 'ى', 'آ']); // ا ٱ ى آ
const ARABIC_RUN = /[؀-ۿ]+(?:[  ]+[؀-ۿ]+)*/g;

export function lintArabic(text) {
  const problems = [];
  const words = String(text).split(/[\s،؛؟.!:«»()\-–—"'/,?]+/).filter((w) => IS_LETTER.test(w));
  for (const word of words) {
    if (word.includes('ـ')) continue; // letter shapes shown with tatweel
    const letters = [];
    for (const ch of word) {
      if (IS_LETTER.test(ch)) letters.push({ ch, marks: [] });
      else if (IS_MARK.test(ch) && letters.length) letters[letters.length - 1].marks.push(ch);
    }
    if (letters.length < 2) continue; // isolated letter
    letters.forEach((L, i) => {
      const prev = letters[i - 1], next = letters[i + 1];
      const m = L.marks;
      const vowels = m.filter((x) => VOWELS.includes(x));
      const where = `«${word}» letter ${i + 1} (${L.ch})`;
      if (!m.length) {
        if (FREE.has(L.ch)) return;
        if (L.ch === 'و' && prev && prev.marks.includes(DAMMA)) return;        // ū
        if (L.ch === 'ي' && prev && prev.marks.includes(KASRA)) return;        // ī
        if (L.ch === 'ل' && next && next.marks.includes(SHADDA) && prev &&
            (prev.ch === 'ا' || prev.ch === 'ٱ' || (prev.ch === 'ل' && prev.marks.includes(KASRA)))) return; // sun-letter article
        problems.push(`${where}: no vowel sign`);
        return;
      }
      if (vowels.length > 1) problems.push(`${where}: two vowel signs`);
      if (vowels.length && m.includes(SUKUN)) problems.push(`${where}: vowel + sukūn`);
      if (m.includes(SHADDA) && !vowels.length && !m.includes(DAGGER)) problems.push(`${where}: shadda without a vowel`);
      if (m.some((x) => TANWIN.includes(x))) {
        const rest = letters.slice(i + 1);
        if (!rest.every((r) => r.ch === 'ا' || r.ch === 'ى')) problems.push(`${where}: tanwīn not at word end`);
      }
      if (m.length === 1 && m[0] === MADDA && L.ch !== 'ا') problems.push(`${where}: stray madda`);
    });
  }
  return problems;
}

function lintProse(where, text) {
  if (!text) return;
  const runs = String(text).match(ARABIC_RUN) || [];
  for (const run of runs) for (const p of lintArabic(run)) err(where, `prose Arabic ${p}`);
}

// ---------------------------------------------------------------- structure
function validate() {
  const syllabus = readJSON('content/syllabus.json');
  const locIndex = readJSON('locales/index.json');
  const def = locIndex.default;
  const sylDef = readJSON(`locales/${def}/syllabus.json`);
  const refs = readJSON('content/references.json');
  if (syllabus.sample) for (const p of lintArabic(syllabus.sample.ar)) err('syllabus.sample', p);

  let examples = 0, lessons = 0;
  for (const level of syllabus.levels) {
    if (!sylDef.levels?.[level.id]?.title) err(`syllabus/${level.id}`, 'missing level title');
    for (const ls of level.lessons) {
      const where = `${level.id}/${ls.id}`;
      const meta = sylDef.lessons?.[ls.id];
      if (!meta?.title || !meta?.summary) err(where, 'missing syllabus title/summary');
      if (ls.status !== 'ready') continue;
      lessons++;
      const cPath = `content/lessons/${level.id}/${ls.id}.json`;
      const lPath = `locales/${def}/lessons/${level.id}/${ls.id}.json`;
      if (!existsSync(join(ROOT, cPath))) { err(where, `missing ${cPath}`); continue; }
      if (!existsSync(join(ROOT, lPath))) { err(where, `missing ${lPath}`); continue; }
      const c = readJSON(cPath), L = readJSON(lPath);
      if (c.id !== ls.id) err(where, `content id "${c.id}" does not match syllabus`);
      if (!L.title) err(where, 'locale: missing title');
      if (!L.summary) err(where, 'locale: missing summary');
      lintProse(`${where} summary`, L.summary);
      lintProse(`${where} intro`, L.intro);
      (L.takeaways || []).forEach((t, i) => lintProse(`${where} takeaway ${i + 1}`, t));
      for (const s of c.sources || []) if (!refs[s.ref]) err(where, `unknown reference "${s.ref}"`);

      for (const s of c.sections) {
        const seen = new Set();
        const sw = `${where}#${s.id}`;
        const ls10n = L.sections?.[s.id];
        if (!ls10n?.title) err(sw, 'locale: missing section title');
        if (ls10n) for (const k of ['body', 'after', 'afterTable']) lintProse(`${sw} ${k}`, ls10n[k]);
        const exs = s.examples || [];
        if (exs.length < 4 || exs.length > 5) err(sw, `has ${exs.length} examples (need 4–5)`);
        for (const ex of exs) {
          const ew = `${sw}/${ex.id}`;
          examples++;
          if (seen.has(ex.id)) err(ew, 'duplicate example id in section');
          seen.add(ex.id);
          if (!ex.ar) { err(ew, 'missing Arabic'); continue; }
          for (const p of lintArabic(ex.ar)) err(ew, p);
          if (!ex.tl) err(ew, 'missing transliteration');
          const lx = ls10n?.examples?.[ex.id];
          if (!lx?.tr) err(ew, 'locale: missing translation');
          if (!lx?.note) err(ew, 'locale: missing grammar note');
          lintProse(`${ew} note`, lx?.note);
          lintProse(`${ew} tr`, lx?.tr);
        }
        for (const tb of s.tables || []) {
          const tw = `${sw} table ${tb.id}`;
          const lt = ls10n?.tables?.[tb.id] || {};
          for (const col of tb.columns) if (!lt.headers?.[col.key]) err(tw, `missing header for column "${col.key}"`);
          if (lt.rows && lt.rows.length !== tb.rows.length) err(tw, `locale rows (${lt.rows.length}) ≠ content rows (${tb.rows.length})`);
          lintProse(`${tw} caption`, lt.caption);
          tb.rows.forEach((row, ri) => {
            const merged = { ...row, ...(lt.rows?.[ri] || {}) };
            for (const col of tb.columns) {
              const v = merged[col.key];
              if (v == null || v === '') { err(tw, `row ${ri + 1} empty "${col.key}"`); continue; }
              if (col.type === 'ar') for (const p of lintArabic(v)) err(`${tw} row ${ri + 1}`, p);
              if (col.type === 'text') lintProse(`${tw} row ${ri + 1}`, v);
            }
          });
        }
      }

      // other locales: warn about missing pieces (the app falls back to default)
      for (const loc of locIndex.locales) {
        if (loc.code === def) continue;
        const p = `locales/${loc.code}/lessons/${level.id}/${ls.id}.json`;
        if (!existsSync(join(ROOT, p))) warn(where, `not yet translated into ${loc.code}`);
      }
    }
  }

  // UI strings: other locales should define every key of the default
  const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, pre + k + '.') : [pre + k]));
  const defKeys = flat(readJSON(`locales/${def}/ui.json`));
  for (const loc of locIndex.locales) {
    if (loc.code === def) continue;
    const p = `locales/${loc.code}/ui.json`;
    if (!existsSync(join(ROOT, p))) { err(`locales/${loc.code}`, 'missing ui.json'); continue; }
    const have = new Set(flat(readJSON(p)));
    for (const k of defKeys) if (!have.has(k)) warn(`locales/${loc.code}/ui.json`, `missing key ${k}`);
  }
  return { lessons, examples };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const { lessons, examples } = validate();
  for (const w of warnings) console.warn('warn  ' + w);
  for (const e of errors) console.error('ERROR ' + e);
  console.log(`\n${lessons} ready lessons, ${examples} examples checked — ${errors.length} error(s), ${warnings.length} warning(s).`);
  process.exit(errors.length ? 1 : 0);
}
