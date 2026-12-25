import assert from 'node:assert/strict';
import {
  DICTS,
  getRentLang,
  setRentLang,
  t,
  rentHeroDefaults,
  rentHomeSteps,
} from './rentI18n.js';

const prev = getRentLang();

try {
  setRentLang('en');
  assert.equal(getRentLang(), 'en');
  assert.equal(t('fleet'), 'Fleet');
  assert.equal(t('welcome_named', { name: 'Anna' }), 'Welcome, Anna');
  assert.equal(rentHeroDefaults('en').title, 'Rental for the extraordinary');
  assert.equal(t('flagship_bento_title'), 'What’s included');
  assert.equal(rentHomeSteps('en')[0].title, 'Pick a vehicle');

  setRentLang('el');
  assert.equal(t('fleet'), 'Στόλος');
  assert.equal(t('welcome_named', { name: 'Άννα' }), 'Καλώς ήρθες, Άννα');

  for (const key of Object.keys(DICTS.en)) {
    assert.ok(DICTS.el[key], `missing el key: ${key}`);
  }
  for (const key of Object.keys(DICTS.el)) {
    assert.ok(DICTS.en[key], `missing en key: ${key}`);
  }
} finally {
  setRentLang(prev);
}

console.log('rentI18n.test.js OK');
