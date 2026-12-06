#!/usr/bin/env node
/** Unit tests: node --test scripts/test.mjs  (no dependencies) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lintArabic } from './validate-content.mjs';

const require = createRequire(import.meta.url);
const AT = require('../docs/assets/js/arabic.js');
const MD = require('../docs/assets/js/markdown.js');

const CGJ = '͏';
const stripTags = (h) => h.replace(/<[^>]+>/g, '');
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

test('wrapDiacritics wraps every mark run and nothing else', () => {
  const html = AT.wrapDiacritics('كَتَبَ');
  assert.equal(html, 'ك<span class="diacritic">َ</span>ت<span class="diacritic">َ</span>ب<span class="diacritic">َ</span>');
});

test('consecutive marks (shadda + vowel) share one span', () => {
  const html = AT.wrapDiacritics('مُحَمَّدٌ');
  assert.match(html, /م<span class="diacritic">َّ<\/span>/);
  assert.equal((html.match(/<span/g) || []).length, 4);
});

test('letters are never separated from each other: text content round-trips', () => {
  const samples = ['بِسْمِ ٱللَّهِ ٱلرَّحْمٰنِ ٱلرَّحِيمِ', 'الْمُعَلِّمَةُ فِي الْفَصْلِ', 'قَرَأْتُ الْقُرْآنَ', 'هٰذَا كِتَابٌ'];
  for (const s of samples) {
    assert.equal(AT.denormalize(decode(stripTags(AT.wrapDiacritics(s)))), s);
    // between two consecutive letters there is never a tag
    const html = AT.wrapDiacritics(s);
    assert.doesNotMatch(html, /[ء-ي]<span[^>]*>[ء-ي]/);
  }
});

test('dagger alif (U+0670) and madda are treated as marks', () => {
  assert.match(AT.wrapDiacritics('هٰذَا'), /ه<span class="diacritic">ٰ<\/span>/);
  const madda = AT.wrapDiacritics('آمَنَ');
  assert.ok(madda.startsWith('ا' + CGJ + '<span class="diacritic">ٓ</span>'), madda);
});

test('hamza seats stay letters (hamza is a consonant)', () => {
  const html = AT.wrapDiacritics('سُؤَالٌ');
  assert.match(html, /^س<span class="diacritic">ُ<\/span>ؤ<span class="diacritic">َ<\/span>/);
});

test('normalize inserts CGJ inside alif-maddah; denormalize reverses it', () => {
  assert.equal(AT.normalize('آ'), 'ا' + CGJ + 'ٓ');
  assert.equal(AT.denormalize(AT.normalize('الْقُرْآنُ')), 'الْقُرْآنُ');
});

test('stripDiacritics removes all marks but keeps letters and spacing', () => {
  assert.equal(AT.stripDiacritics('الْكِتَابُ جَدِيدٌ'), 'الكتاب جديد');
});

test('HTML is escaped, non-Arabic text untouched', () => {
  assert.equal(AT.wrapDiacritics('<b>&'), '&lt;b&gt;&amp;');
  assert.equal(AT.wrapDiacritics('plain text'), 'plain text');
});

test('overlay rendering: base (full, red) + knockout + top (bare) layers', () => {
  const html = AT.renderArabic('كِتَابٌ', { mode: 'overlay', block: true });
  assert.match(html, /^<div class="ar ar-block ar-stack" lang="ar" dir="rtl">/);
  assert.match(html, /<span class="ar-stack__base">كِتَابٌ<\/span>/);
  assert.match(html, /<span class="ar-stack__knock" aria-hidden="true">كتاب<\/span>/);
  assert.match(html, /<span class="ar-stack__top" aria-hidden="true">كتاب<\/span>/);
});

test('span rendering sets lang/dir', () => {
  const html = AT.renderArabic('مِنْ', { mode: 'span' });
  assert.match(html, /^<span class="ar ar-inline" lang="ar" dir="rtl">/);
});

test('Arabic runs inside English prose are wrapped; tags untouched', () => {
  const html = MD.inline('The word **كِتَابٌ** means *book*.', { mode: 'span' });
  assert.match(html, /<strong><span class="ar ar-inline" lang="ar" dir="rtl">/);
  assert.match(html, /<em>book<\/em>/);
  const multi = MD.inline('Say مَا اسْمُكَ؟ politely', { mode: 'span' });
  assert.equal((multi.match(/class="ar ar-inline"/g) || []).length, 1, 'a multi-word run stays one element');
});

test('markdown: lists, callouts, tables, lesson links, escaping', () => {
  const html = MD.render('- a\n- b\n\n> tip\n\n| A | B |\n|---|---|\n| x | بَيْتٌ |\n\n[go](lesson:a1-02) <script>', {
    mode: 'span', resolveLesson: (id) => '#/en/a1/' + id
  });
  assert.match(html, /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.match(html, /<blockquote><p>tip<\/p><\/blockquote>/);
  assert.match(html, /<td class="cell-ar">/);
  assert.match(html, /href="#\/en\/a1\/a1-02"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(MD.inline('[x](javascript:alert(1))'), /javascript:/);
});

test('linter accepts correctly vocalised text', () => {
  const ok = ['الْكِتَابُ جَدِيدٌ', 'الشَّمْسُ حَارَّةٌ', 'هٰذَا كِتَابٌ', 'رَأَيْتُ كِتَابًا', 'كَتَبْتُ بِالْقَلَمِ',
    'الْهَدِيَّةُ لِلطَّالِبِ', 'أُولٰئِكَ الطُّلَّابُ', 'هٰذَا مُسْتَشْفًى', 'السَّمَاءُ زَرْقَاءُ', 'فِي الْبَيْتِ', 'قَرَأْتُ الْقُرْآنَ'];
  for (const s of ok) assert.deepEqual(lintArabic(s), [], s);
});

test('linter catches missing and contradictory vowels', () => {
  assert.ok(lintArabic('الكتاب جديد').length > 0);
  assert.ok(lintArabic('كِتَابٌ جَدِيد').some((p) => p.includes('no vowel')), 'missing case ending');
  assert.ok(lintArabic('بَيت').some((p) => p.includes('no vowel')), 'diphthong without sukūn');
  assert.ok(lintArabic('كَِتَابٌ').some((p) => p.includes('two vowel')));
  assert.ok(lintArabic('مُحَمّدٌ').some((p) => p.includes('shadda without')));
  assert.ok(lintArabic('كٌتَابُ').some((p) => p.includes('tanwīn not at word end')));
});

test('bare layer keeps a dagger alif only after a non-joining letter', () => {
  assert.equal(AT.bareLayerText('ذٰلِكَ'), 'ذٰلك');
  assert.equal(AT.bareLayerText('هٰذَا'), 'هذا');
  assert.equal(AT.bareLayerText('الرَّحْمٰنِ'), 'الرحمن');
});

test('Arabic phrases with ASCII punctuation stay one RTL run (correct reading order)', () => {
  const html = MD.inline('Parse: الْعِلْمُ: مُبْتَدَأٌ. نَافِعٌ: خَبَرٌ. Then English.', { mode: 'span' });
  assert.equal((html.match(/class="ar ar-inline"/g) || []).length, 1);
  assert.match(html, /<\/span>\. Then English\.$/, 'trailing period stays outside the run');
  const paren = MD.inline('كِتَابٌ (book) and كُتُبٌ', { mode: 'span' });
  assert.equal((paren.match(/class="ar ar-inline"/g) || []).length, 2, 'parentheses are not absorbed');
});
