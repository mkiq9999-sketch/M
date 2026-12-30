import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_THEME_CONFIG,
  THEME_PRESETS,
  sanitizeThemeConfig,
} from '../src/lib/theme.ts';

test('sanitizeThemeConfig accepts safe custom fonts/sizes/colors and rejects unsafe values', () => {
  assert.deepEqual(sanitizeThemeConfig(null), {
    ...DEFAULT_THEME_CONFIG,
    presetId: undefined,
  });

  // Safe custom font, sizes, radius, and field/button colors are preserved
  const custom = sanitizeThemeConfig({
    isDark: false,
    accentColor: '#1f4f7a',
    bgColor: '#fff',
    textColor: '#111827',
    fieldBgColor: '#fefefe',
    fieldBorderColor: '#3b82f6',
    buttonColor: '#0f766e',
    buttonTextColor: '#ffffff',
    fontFamily: 'Noto Kufi Arabic',
    fontSize: 19,
    inputFontSize: 21,
    cardRadius: '14px',
    lineHeight: 1.9,
  });

  assert.equal(custom.bgColor, '#ffffff');
  assert.equal(custom.textColor, '#111827');
  assert.equal(custom.fieldBgColor, '#fefefe');
  assert.equal(custom.fieldBorderColor, '#3b82f6');
  assert.equal(custom.buttonColor, '#0f766e');
  assert.equal(custom.buttonTextColor, '#ffffff');
  assert.equal(custom.fontFamily, 'Noto Kufi Arabic');
  assert.equal(custom.fontSize, 19);
  assert.equal(custom.inputFontSize, 21);
  assert.equal(custom.cardRadius, '14px');
  assert.equal(custom.lineHeight, 1.9);

  // Unsafe / out-of-range values fall back safely
  const weird = sanitizeThemeConfig({
    isDark: 'yes',
    accentColor: 'javascript:alert(1)',
    bgColor: 'red',
    textColor: 'not-hex',
    fieldBgColor: 'url(evil)',
    fieldBorderColor: '123',
    buttonColor: 'blue',
    buttonTextColor: 'none',
    colorStyle: 'neon',
    fontFamily: 'BadFont;color:red',
    fontSize: 99,
    inputFontSize: 6,
    density: 'extreme',
    sidebarWidth: 'giant',
    contentWidth: 'infinite',
    cardRadius: '999px',
    lineHeight: 4.5,
    showSecondaryInfo: 'no',
    showSidebarClock: 1,
    showNavCounts: 'off',
  });

  assert.equal(weird.isDark, true);
  assert.equal(weird.accentColor, DEFAULT_THEME_CONFIG.accentColor);
  assert.equal(weird.bgColor, '');
  assert.equal(weird.textColor, '');
  assert.equal(weird.fieldBgColor, '');
  assert.equal(weird.fieldBorderColor, '');
  assert.equal(weird.buttonColor, '');
  assert.equal(weird.buttonTextColor, '');
  assert.equal(weird.colorStyle, 'calm');
  assert.equal(weird.fontFamily, DEFAULT_THEME_CONFIG.fontFamily);
  assert.equal(weird.fontSize, DEFAULT_THEME_CONFIG.fontSize);
  assert.equal(weird.inputFontSize, DEFAULT_THEME_CONFIG.fontSize);
  assert.equal(weird.density, 'comfortable');
  assert.equal(weird.sidebarWidth, 'normal');
  assert.equal(weird.contentWidth, 'balanced');
  assert.equal(weird.cardRadius, DEFAULT_THEME_CONFIG.cardRadius);
  assert.equal(weird.lineHeight, DEFAULT_THEME_CONFIG.lineHeight);
  assert.equal(weird.showSecondaryInfo, DEFAULT_THEME_CONFIG.showSecondaryInfo);
  assert.equal(weird.showSidebarClock, DEFAULT_THEME_CONFIG.showSidebarClock);
  assert.equal(weird.showNavCounts, DEFAULT_THEME_CONFIG.showNavCounts);
});

test('all 6 coordinated THEME_PRESETS sanitize cleanly without losing properties', () => {
  assert.equal(THEME_PRESETS.length, 6);
  for (const preset of THEME_PRESETS) {
    const clean = sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      isDark: preset.isDark,
      accentColor: preset.accentColor,
      bgColor: preset.bgColor,
      textColor: preset.textColor,
      colorStyle: preset.colorStyle,
      presetId: preset.id,
    });
    assert.equal(clean.isDark, preset.isDark);
    assert.equal(clean.accentColor, preset.accentColor);
    assert.equal(clean.bgColor, preset.bgColor);
    assert.equal(clean.textColor, preset.textColor);
    assert.equal(clean.colorStyle, preset.colorStyle);
    assert.equal(clean.presetId, preset.id);
  }
});

test('SQLite user_preferences isolates themes per user and persists flexible custom fields & buttons', async () => {
  const tempRoot = path.resolve(process.cwd(), 'data', `.sadeed-theme-test-${Date.now()}`);
  fs.mkdirSync(tempRoot, { recursive: true });
  const tempDbPath = path.join(tempRoot, 'test.sqlite');
  process.env.SQLITE_DB_PATH = tempDbPath;

  const { closeDb } = await import('../server/db.ts');
  const { loadUserPreferences, saveUserPreferences } = await import('../server/userDataStore.ts');

  try {
    assert.equal(loadUserPreferences('user-a').themeConfig, null);

    const userATheme = sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      isDark: true,
      accentColor: '#146c53',
      fieldBgColor: '#192433',
      fieldBorderColor: '#3b82f6',
      buttonColor: '#059669',
      buttonTextColor: '#ffffff',
      colorStyle: 'vivid',
      fontFamily: 'Readex Pro',
      fontSize: 17,
      inputFontSize: 18,
      cardRadius: '14px',
      density: 'compact',
      sidebarWidth: 'wide',
      contentWidth: 'wide',
      showSidebarClock: true,
      showNavCounts: false,
      presetId: 'deep-night',
    });

    const userBTheme = sanitizeThemeConfig({
      ...DEFAULT_THEME_CONFIG,
      isDark: false,
      accentColor: '#7f2433',
      fontSize: 14,
      sidebarWidth: 'compact',
      contentWidth: 'narrow',
      showSecondaryInfo: false,
      presetId: 'burgundy-formal',
    });

    saveUserPreferences('user-a', userATheme as unknown as Record<string, unknown>);
    saveUserPreferences('user-b', userBTheme as unknown as Record<string, unknown>);

    const loadedA = loadUserPreferences('user-a');
    const loadedB = loadUserPreferences('user-b');
    const loadedC = loadUserPreferences('user-c');

    assert.deepEqual(sanitizeThemeConfig(loadedA.themeConfig), userATheme);
    assert.deepEqual(sanitizeThemeConfig(loadedB.themeConfig), userBTheme);
    assert.equal(loadedC.themeConfig, null);
    assert.ok(loadedA.updatedAt);

    // Overwrite user-a without affecting user-b
    const updatedA = { ...userATheme, density: 'comfortable' as const, isDark: false };
    saveUserPreferences('user-a', updatedA as unknown as Record<string, unknown>);
    assert.deepEqual(sanitizeThemeConfig(loadUserPreferences('user-a').themeConfig), updatedA);
    assert.deepEqual(sanitizeThemeConfig(loadUserPreferences('user-b').themeConfig), userBTheme);
  } finally {
    closeDb();
    delete process.env.SQLITE_DB_PATH;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
