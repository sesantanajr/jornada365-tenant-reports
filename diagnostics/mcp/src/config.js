import os from 'node:os';
import path from 'node:path';

export const VERSION = '1.0.0';
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Reads the configuration once, when the program starts. The address of the site comes only from
 * here: no tool accepts an address, so a text read from a page can never send the password elsewhere.
 */
export function readConfig(env = process.env) {
  // Claude Desktop may hand over the placeholder itself when an optional field is left empty.
  const value = (name) => { const v = (env[name] ?? '').trim(); return v.includes('${') ? '' : v; };
  const config = {
    site: '',
    user: value('J365_USER'),
    password: value('J365_APP_PASSWORD'),
    folder: value('J365_EVIDENCE_DIR') || path.join(os.homedir(), 'Documents', 'Jornada365'),
    problem: '',
  };
  const address = value('J365_SITE_URL');
  if (!address) {
    config.problem = 'Falta o endereço do site. Informe J365_SITE_URL na configuração do servidor MCP, por exemplo https://portal.exemplo.com.br.';
    return config;
  }
  let url;
  try { url = new URL(address.includes('://') ? address : `https://${address}`); } catch { /* explained below */ }
  if (!url || !['https:', 'http:'].includes(url.protocol)) {
    config.problem = 'J365_SITE_URL não é um endereço válido. Exemplo: https://portal.exemplo.com.br.';
  } else if (url.username || url.password) {
    config.problem = 'Retire usuário e senha do endereço do site. Eles têm campos próprios: J365_USER e J365_APP_PASSWORD.';
  } else if (url.protocol === 'http:' && !LOCAL.has(url.hostname)) {
    config.problem = 'O endereço do site precisa começar com https://, porque a senha de aplicativo vai em cada pedido.';
  } else {
    config.site = url.origin + url.pathname.replace(/\/(wp-admin|wp-json)?\/?$/, '').replace(/\/+$/, '');
  }
  return config;
}
