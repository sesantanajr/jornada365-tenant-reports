import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';

const site = (address) => readConfig({ J365_SITE_URL: address });

test('the address is accepted the way people copy it', () => {
  for (const address of ['https://portal.exemplo.com.br', 'https://portal.exemplo.com.br/', 'portal.exemplo.com.br', ' https://portal.exemplo.com.br/wp-admin/ ', 'https://portal.exemplo.com.br/wp-json/']) {
    assert.deepEqual([site(address).site, site(address).problem], ['https://portal.exemplo.com.br', ''], address);
  }
  assert.equal(site('https://exemplo.com.br/portal/').site, 'https://exemplo.com.br/portal');
});

test('addresses that would expose the password are refused', () => {
  for (const [address, reason] of [['http://portal.exemplo.com.br', /https/], ['https://ana:segredo@portal.exemplo.com.br', /J365_USER/], ['ftp://portal.exemplo.com.br', /não é um endereço/], ['https://', /não é um endereço/], ['', /Falta o endereço/]]) {
    assert.equal(site(address).site, '', address);
    assert.match(site(address).problem, reason);
    assert.doesNotMatch(site(address).problem, /segredo/);
  }
  assert.equal(site('http://localhost:8080').site, 'http://localhost:8080');
});

test('fields left empty in Claude Desktop count as empty', () => {
  const config = readConfig({ J365_SITE_URL: 'https://portal.exemplo.com.br', J365_USER: '${user_config.user}', J365_APP_PASSWORD: '${user_config.password}', J365_EVIDENCE_DIR: '${user_config.folder}' });
  assert.deepEqual([config.user, config.password], ['', '']);
  assert.match(config.folder, /Jornada365$/);
});
