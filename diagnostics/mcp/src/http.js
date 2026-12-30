import { VERSION } from './config.js';

const LIMIT = 8 * 1024 * 1024;
const TOO_LARGE = 'J365_TOO_LARGE';

/** One request. Redirects are never followed: a password must not travel to an address nobody configured. */
export async function request(url, { method = 'GET', headers = {}, timeout = 30000 } = {}) {
  const started = performance.now();
  const response = await fetch(url, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': `Jornada365-MCP/${VERSION}`, ...headers },
  });
  const ms = Math.round(performance.now() - started);
  return { status: response.status, headers: response.headers, ms, body: await read(response) };
}

async function read(response) {
  if (!response.body) return '';
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > LIMIT) throw Object.assign(new Error('response over the size limit'), { code: TOO_LARGE });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Cloudflare asked for a browser check instead of handing the request to the site. */
export const challenged = (r) => r.headers.get('cf-mitigated') === 'challenge';

/** What a company's proxy or antivirus causes when it opens HTTPS connections with its own certificate. */
const REPLACED = 'O certificado HTTPS não é de uma autoridade que o Node.js reconhece. Se um proxy ou antivírus da empresa troca os certificados, crie neste computador a variável de ambiente NODE_USE_SYSTEM_CA com o valor 1 e abra o programa de novo.';

/** Network failure in words. */
export function networkProblem(error) {
  // The first one that is a name: the code of a DOMException, as the one of a timeout, is a number.
  const code = [error?.cause?.code, error?.code, error?.name].find((c) => typeof c === 'string' && c) ?? '';
  const known = {
    ENOTFOUND: 'O endereço do site não existe no DNS. Confira J365_SITE_URL.',
    EAI_AGAIN: 'O DNS deste computador não respondeu. Confira a internet.',
    ECONNREFUSED: 'O servidor recusou a conexão.',
    ECONNRESET: 'O servidor encerrou a conexão no meio.',
    TimeoutError: 'O site demorou demais para responder.',
    UND_ERR_CONNECT_TIMEOUT: 'O servidor não aceitou a conexão a tempo.',
    CERT_HAS_EXPIRED: 'O certificado HTTPS do site venceu.',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'O certificado HTTPS do site não é de uma autoridade reconhecida.',
    SELF_SIGNED_CERT_IN_CHAIN: REPLACED,
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: REPLACED,
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'O site não envia a cadeia completa do certificado HTTPS.',
    ERR_TLS_CERT_ALTNAME_INVALID: 'O certificado HTTPS é de outro endereço.',
    [TOO_LARGE]: 'A resposta do site passou de 8 MB. Peça um período menor.',
  };
  if (known[code]) return known[code];
  return code ? `Não foi possível falar com o site (${code}).` : (error?.message || 'Não foi possível falar com o site.');
}
