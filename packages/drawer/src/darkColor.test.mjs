import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('./darkColor.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { darkColor } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const lightness = (hex) => {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  return (Math.max(...channels) + Math.min(...channels)) / 2;
};

test('light surfaces and borders turn dark, dark text turns light', () => {
  const surface = lightness(darkColor('#FFFFFF', 'bg'));
  assert(surface >= 0.15 && surface < 0.2, 'dark grey, not near black');
  assert(lightness(darkColor('#F3F4F6', 'bg')) > lightness(darkColor('#FFFFFF', 'bg')));
  assert(lightness(darkColor('#E6E1D7', 'line')) < 0.4);
  for (const text of ['#000', '#18251F', '#21483B', '#738078', '#A64237']) {
    assert(lightness(darkColor(text, 'fg')) > 0.65, text);
  }
});

test('brand fills, white text, translucent overlays and unknown values stay as designed', () => {
  assert.equal(darkColor('#21483B', 'bg'), '#21483B');
  assert.equal(darkColor('#FFFFFF', 'fg'), '#FFFFFF');
  assert.equal(darkColor('rgba(16,29,23,0.48)', 'bg'), 'rgba(16,29,23,0.48)');
  assert.equal(darkColor('rgba(255,255,255,0.2)', 'bg'), 'rgba(255,255,255,0.2)');
  assert.equal(darkColor('transparent', 'bg'), 'transparent');
});
