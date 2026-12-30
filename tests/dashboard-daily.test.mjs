// Tests for the wall dashboard's word and bird of the day (dashboard/js/daily.js).
// Run: node --test tests/*.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { WORDS, JAPANESE, KANA_USE, BIRDS, wordOn, japaneseOn, glyphSounds, birdOn } = createRequire(import.meta.url)("../dashboard/js/daily.js");
const days = (count) => Array.from({ length: count }, (_, i) => new Date(2026, 11, 28 + i, 12));

test("nothing is listed twice, and it all fits its card", () => {
  for (const list of [WORDS, JAPANESE, BIRDS]) assert.equal(new Set(list.map(([name]) => name)).size, list.length);
  for (const [word, , meaning] of WORDS) assert.ok(word.length <= 14 && meaning.length <= 46, word);
  for (const [name, months] of BIRDS) assert.ok(name.length <= 25 && months.length, name);
});

test("every bird has several photos, none shared with another", () => {
  const photos = createRequire(import.meta.url)("../dashboard/js/bird-photos.js");
  assert.deepEqual(Object.keys(photos).sort(), BIRDS.map(([name]) => name).sort());
  for (const [name, files] of Object.entries(photos)) {
    assert.ok(files.length >= 4 && files.length <= 50, name);
    for (const file of files) assert.match(file, /^[^|]+\.(jpe?g|png)$/i);
  }
  const all = Object.values(photos).flat();
  assert.equal(new Set(all).size, all.length);
});

test("every word comes round before any repeats", () => {
  assert.equal(new Set(days(WORDS.length).map((d) => wordOn(d).word)).size, WORDS.length);
});

// Hepburn, from the hiragana.
function romaji(kana) {
  const ROWS = { "": "あいうえお", k: "かきくけこ", s: "さしすせそ", t: "たちつてと", n: "なにぬねの", h: "はひふへほ", m: "まみむめも", r: "らりるれろ", g: "がぎぐげご", z: "ざじずぜぞ", d: "だぢづでど", b: "ばびぶべぼ", p: "ぱぴぷぺぽ" };
  const sound = { や: "ya", ゆ: "yu", よ: "yo", わ: "wa", ん: "n" };
  for (const [c, row] of Object.entries(ROWS)) [...row].forEach((k, i) => { sound[k] = c + "aiueo"[i]; });
  Object.assign(sound, { し: "shi", ち: "chi", つ: "tsu", ふ: "fu", じ: "ji", ぢ: "ji", づ: "zu" });
  let out = "";
  for (const k of kana) {
    if ("ゃゅょ".includes(k)) out = out.slice(0, -1) + (/(sh|ch|j)i$/.test(out) ? "" : "y") + "auo"["ゃゅょ".indexOf(k)];
    else if (k === "っ") out += "*";
    else { assert.ok(sound[k], `${k} in ${kana}`); out += sound[k]; }
  }
  return out.replace(/\*(.)/g, "$1$1").replace(/o[ou]/g, "ō").replace(/uu/g, "ū");
}

test("the Japanese words sound as their hiragana says, and fit the card", () => {
  for (const [written, kana, sound, meaning] of JAPANESE) {
    assert.equal(sound, romaji(kana), written);
    // Any hiragana in the written word is in its reading too, in order.
    const parts = written.split(/[^ぁ-ん]+/);
    assert.match(kana, new RegExp(`^${parts.join(".+")}$`), written);
    assert.ok(written.length <= 4 && kana.length <= 7 && `${sound} · ${meaning}`.length <= 28, written);
  }
});

test("each glyph has its own sound, and together they make the word's", () => {
  const split = (kana) => glyphSounds(kana).map(({ glyphs, sound }) => `${glyphs} ${sound}`);
  assert.deepEqual(split("きのう"), ["き ki", "の no", "う u"]);
  assert.deepEqual(split("がっこう"), ["が ga", "っ k", "こ ko", "う u"]);
  assert.deepEqual(split("でんしゃ"), ["で de", "ん n", "しゃ sha"]);
  for (const [, kana, sound] of JAPANESE) {
    const parts = glyphSounds(kana);
    assert.ok(parts.every((p) => p.sound), kana);
    assert.equal(parts.map((p) => p.glyphs).join(""), kana);
    assert.equal(parts.map((p) => p.sound).join("").replace(/o[ou]/g, "ō").replace(/uu/g, "ū"), sound);
  }
});

test("the hiragana come up about as often as they are used, and no word comes back soon", () => {
  const shown = days(730).map((d) => japaneseOn(d).kana);
  assert.equal(new Set(shown).size, JAPANESE.length);
  shown.forEach((kana, i) => assert.ok(!shown.slice(i + 1, i + 46).includes(kana), `${kana}, day ${i}`));
  const overlap = (words) => {
    const glyphs = [...words.join("")].filter((glyph) => KANA_USE[glyph]);
    const total = Object.values(KANA_USE).reduce((a, b) => a + b);
    return Object.entries(KANA_USE).reduce((sum, [glyph, use]) =>
      sum + Math.min(use / total, glyphs.filter((g) => g === glyph).length / glyphs.length), 0);
  };
  assert.ok(overlap(shown) > 0.97, `two years: ${overlap(shown)}`);
  assert.ok(overlap(shown.slice(0, 90)) > 0.85, `three months: ${overlap(shown.slice(0, 90))}`);
});

test("every hiragana in use is in some word, but for を, which is only a particle", () => {
  const used = new Set(JAPANESE.map(([, kana]) => kana).join(""));
  const all = "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽゃゅょっ";
  assert.deepEqual([...all].filter((glyph) => !used.has(glyph)), []);
});

test("the same all day, whatever was asked before", () => {
  const morning = new Date(2027, 2, 14, 0, 1), night = new Date(2027, 2, 14, 23, 59);
  const [word, bird] = [wordOn(morning), birdOn(morning)];
  birdOn(new Date(2028, 0, 1));
  assert.deepEqual([wordOn(night), birdOn(night)], [word, bird]);
});

test("birds are in season, none is back within a month, and all get a turn", () => {
  const last = new Map();
  days(365 * 10).forEach((date, i) => {
    const { name } = birdOn(date);
    assert.ok(BIRDS.find((b) => b[0] === name)[1].includes(date.getMonth() + 1), `${name} on ${date.toDateString()}`);
    if (last.has(name)) assert.ok(i - last.get(name) > 30, `${name} again on ${date.toDateString()}`);
    last.set(name, i);
  });
  assert.equal(last.size, BIRDS.length);
});
