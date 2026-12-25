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
  assert.equal(t('menu_booking_hint'), 'View & manage booking');
  assert.equal(t('menu_checkin_hint'), 'Complete documents ahead');
  assert.equal(t('sign_out'), 'Sign out');
  assert.equal(t('welcome_named', { name: 'Anna' }), 'Welcome, Anna');
  assert.equal(rentHeroDefaults('en').title, 'Car rental');
  assert.equal(rentHomeSteps('en')[0].title, 'Pick a vehicle');

  setRentLang('el');
  assert.equal(t('fleet'), 'Στόλος');
  assert.equal(t('menu_booking_hint'), 'Προβολή & διαχείριση κράτησης');
  assert.equal(t('menu_checkin_hint'), 'Έγγραφα πριν την παραλαβή');
  assert.equal(t('sign_out'), 'Έξοδος');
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
