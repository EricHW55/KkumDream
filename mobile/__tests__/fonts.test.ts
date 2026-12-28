/// <reference types="node" />
import fs from 'fs';
import path from 'path';
import { Platform } from 'react-native';

import { handwritingFont } from '../src/theme/typography';

const mobile = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(mobile, file), 'utf8');
const os = Platform.OS;

afterEach(() => {
  Platform.OS = os;
});

test('iOS draws every bold weight with the one face that matches Android', () => {
  Platform.OS = 'ios';

  expect(handwritingFont('500')).toEqual({ fontFamily: 'NanumDaHaengCe' });
  for (const weight of ['600', '700', '800', '900'] as const) {
    expect(handwritingFont(weight)).toEqual({
      fontFamily: 'NanumDaHaengCeBold',
    });
  }
});

test('Android keeps thickening the regular face itself', () => {
  Platform.OS = 'android';

  expect(handwritingFont('800')).toEqual({
    fontFamily: 'NanumDaHaengCe',
    fontWeight: '800',
  });
});

test('every font the iOS app registers is bundled, and nothing else is', () => {
  const registered = [
    ...read('ios/KkumdreamMobile/Info.plist')
      .replace(/<!--[\s\S]*?-->/g, '')
      .matchAll(/<string>(\w+\.ttf)<\/string>/g),
  ].map(match => match[1]);
  const project = read('ios/KkumdreamMobile.xcodeproj/project.pbxproj');
  const files = [...project.matchAll(/path = ([^;]+\.ttf);/g)].map(m => m[1]);

  expect(files.map(file => path.basename(file)).sort()).toEqual(
    [...registered].sort(),
  );
  for (const file of files) {
    expect(fs.existsSync(path.join(mobile, 'ios', file))).toBe(true);
    const name = path.basename(file);
    // One line lists the build file, one puts it in the Resources phase.
    expect(project.split(`/* ${name} in Resources */`)).toHaveLength(3);
  }
});

test('faces baked for iOS stay out of the Android app', () => {
  // Gradle packs all of src/assets.
  const packed = fs.readdirSync(path.join(mobile, 'src/assets/fonts'));

  expect(packed.filter(name => /^NanumDaHaengCe.+\.ttf$/.test(name))).toEqual(
    [],
  );
});
