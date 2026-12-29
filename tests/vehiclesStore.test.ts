import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVehiclePlate } from '../server/vehiclesStore.ts';

describe('vehiclesStore — normalizeVehiclePlate', () => {
  it('converts Arabic-Indic digits and strips spaces/separators', () => {
    assert.equal(normalizeVehiclePlate('كربلاء ١٢٣٤٥ / أ'), 'كربلاء12345ا');
  });

  it('converts Persian digits and removes dashes/slashes/underscores', () => {
    assert.equal(normalizeVehiclePlate('۱۲-۳۴۵_ب\\ج'), '12345بج');
  });

  it('normalizes alef variants, alef maqsura, ta marbuta, diacritics, and tatweel', () => {
    assert.equal(normalizeVehiclePlate('إمارةَ أَلْجَنُوبِ ى'), 'امارهالجنوبي');
    assert.equal(normalizeVehiclePlate('بَغْدَادْ ـ أ ١٢٣'), 'بغدادا123');
    assert.equal(normalizeVehiclePlate('آمنة ىة'), 'امنهيه');
  });

  it('uppercases Latin letters and strips separators', () => {
    assert.equal(normalizeVehiclePlate('iq - 45/ab'), 'IQ45AB');
  });

  it('handles empty and whitespace-only strings safely', () => {
    assert.equal(normalizeVehiclePlate(''), '');
    assert.equal(normalizeVehiclePlate('   - / _  '), '');
  });
});
