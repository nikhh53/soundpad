import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTrim, validateVolume, cleanName, describeHotkey, findConflict, isOwnSoundFile, nameFromFile, normalizeHotkey, sanitizeState, soundExtension } from "../dist/main/store.js";

test("Kürzel: Zehnerblock und F-Tasten dürfen allein stehen", () => {
  assert.equal(normalizeHotkey("num7"), "num7");
  assert.equal(normalizeHotkey("F9"), "F9");
  assert.equal(normalizeHotkey("Alt+Control+F5"), "Control+Alt+F5");
  assert.equal(normalizeHotkey(""), "");
});

test("Kürzel: normale Tasten brauchen Strg oder Alt", () => {
  assert.throws(() => normalizeHotkey("A"), /Strg oder Alt/);
  assert.throws(() => normalizeHotkey("Shift+A"), /Strg oder Alt/);
  assert.equal(normalizeHotkey("Control+A"), "Control+A");
});

test("Kürzel: unbekannte Tasten werden abgelehnt", () => {
  assert.throws(() => normalizeHotkey("Meta+A"), /Unbekannte Taste/);
  assert.throws(() => normalizeHotkey("Control+Foo"), /nicht erlaubt/);
});

test("Kürzel werden lesbar angezeigt", () => {
  assert.equal(describeHotkey("num7"), "Num 7");
  assert.equal(describeHotkey("Control+numadd"), "Strg+Num +");
  assert.equal(describeHotkey(""), "");
});

test("Dateien: nur erlaubte Endungen, eigenes Namensschema", () => {
  assert.equal(soundExtension("C:\\Sounds\\Airhorn.MP3"), ".mp3");
  assert.equal(soundExtension("virus.exe"), null);
  assert.equal(soundExtension("ohne-endung"), null);
  assert.equal(isOwnSoundFile("0123456789abcdef.wav"), true);
  assert.equal(isOwnSoundFile("../0123456789abcdef.wav"), false);
  assert.equal(isOwnSoundFile("meine-datei.wav"), false);
});

test("Namen: aus Dateiname, gekürzt und nie leer", () => {
  assert.equal(nameFromFile("C:\\x\\sad_trombone-final.mp3"), "sad trombone final");
  assert.equal(cleanName("  A   B  "), "A B");
  assert.equal(cleanName("x".repeat(100)).length, 40);
  assert.throws(() => cleanName("   "), /leer/);
});

const pad = (id, hotkey) => ({ id, name: `Pad ${id}`, file: `${id}.wav`, hotkey, color: "red", volume: 1, start: 0, end: 0 });
const A = "aaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbb";

test("Konflikte: gleiches Kürzel bei Pad oder Stopp wird gefunden", () => {
  const state = { pads: [pad(A, "num1")], volume: 1, outputDeviceId: "", stopHotkey: "num0" };
  assert.equal(findConflict(state, B, "num1"), A);
  assert.equal(findConflict(state, B, "num0"), "stop");
  assert.equal(findConflict(state, A, "num1"), null);
  assert.equal(findConflict(state, "stop", "num1"), A);
  assert.equal(findConflict(state, B, ""), null);
});

test("Gespeicherte Daten: kaputte Einträge fallen weg, Doppelte werden entschärft", () => {
  const state = sanitizeState({
    volume: 5,
    stopHotkey: "kaputt+++",
    pads: [pad(A, "num1"), pad(B, "num1"), { id: "../x", file: "x" }, null, pad("cccccccccccccccc", "A")],
  });
  assert.equal(state.volume, 0.8);
  assert.equal(state.stopHotkey, "num0");
  assert.equal(state.pads.length, 3);
  assert.equal(state.pads[0].hotkey, "num1");
  assert.equal(state.pads[1].hotkey, "");
  assert.equal(state.pads[2].hotkey, "");
  assert.deepEqual(sanitizeState("müll").pads, []);
});

test("Schnitt und Lautstärke pro Sound werden geprüft", () => {
  assert.deepEqual(validateTrim(0.5, 0), { start: 0.5, end: 0 });
  assert.deepEqual(validateTrim(0.1234, 2.5678), { start: 0.123, end: 2.568 });
  assert.throws(() => validateTrim(-1, 0), /Ungültig/);
  assert.throws(() => validateTrim(2, 1), /nach dem Start/);
  assert.throws(() => validateTrim(NaN, 0), /Ungültig/);
  assert.equal(validateVolume(0.4), 0.4);
  assert.throws(() => validateVolume(1.5), /Ungültig/);
});

test("Gespeicherte Daten: kaputte Lautstärke und Schnitt fallen auf Standard", () => {
  const state = sanitizeState({ pads: [{ ...pad(A, ""), volume: 9, start: 5, end: 1 }, { ...pad(B, ""), volume: 0.5, start: 1, end: 3 }] });
  assert.deepEqual([state.pads[0].volume, state.pads[0].start, state.pads[0].end], [1, 0, 0]);
  assert.deepEqual([state.pads[1].volume, state.pads[1].start, state.pads[1].end], [0.5, 1, 3]);
});
