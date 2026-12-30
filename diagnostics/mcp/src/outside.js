import tls from 'node:tls';
import { challenged, networkProblem, request } from './http.js';
import { ROUTE } from './portal.js';

const RECOMMENDED = '2.1.0';

/**
 * What any visitor can see: address, certificate, cache, headers and doors left open. Only GET and
 * HEAD requests, without credentials, to the configured site.
 */
export async function lookFromOutside(site) {
  const url = new URL(site);
  // An answer that sends the visitor to another site says nothing about this one, and nothing is asked of the other.
  const get = async (path, options) => {
    const r = await request(site + path, options);
    const elsewhere = movedTo(r, url);
    if (elsewhere) throw Object.assign(new Error('redirected to another site'), { elsewhere, status: r.status });
    return r;
  };
  const fix = 'Se esse for o endereço certo do site, corrija J365_SITE_URL.';
  const [tlsCheck, { answer, error }] = await Promise.all([certificate(url), get('/').then((r) => ({ answer: r }), (e) => ({ error: e }))]);
  const checks = [['tls', 'Certificado HTTPS', tlsCheck], ['page', 'Página do portal', answer ? page(answer)
    : error?.elsewhere ? { status: 'critical', value: `HTTP ${error.status} para ${error.elsewhere}`, advice: `O endereço configurado redireciona para outro. ${fix}` }
    : { status: 'critical', value: networkProblem(error), advice: 'O site não respondeu a este computador, então as outras verificações não foram feitas.' }]];
  if (answer || error?.elsewhere) {
    checks.push(...await Promise.all([
      ['redirect', 'Redirecionamento para HTTPS', redirect(url)],
      ['return_page', 'Página de retorno do login', returnPage(get)],
      ['collector', 'Plugin de diagnóstico', collector(get)],
      ['users', 'Lista pública de usuários', users(get)],
      ['author', 'Nome de login no endereço de autor', author(get)],
      ['xmlrpc', 'XML-RPC', xmlrpc(get)],
      ['debug_log', 'Registro de erros público', log(get)],
    ].map(async ([id, label, check]) => [id, label, await check.catch((e) => (e?.elsewhere
      ? { status: 'info', value: `redireciona para ${e.elsewhere}`, advice: `Não foi conferido: nada é pedido a outro endereço. ${fix}` }
      : { status: 'info', value: networkProblem(e) }))])));
  }
  return checks.flatMap(([id, label, found]) => (found ? [].concat(found) : []).map((c) => ({ id: c.id ?? id, label: c.label ?? label, status: c.status, value: c.value, advice: c.advice ?? '' })));
}

const good = (value) => ({ status: 'good', value });

/** The other origin a redirect leads to, or '' when the answer stays in the configured site. */
function movedTo(r, url) {
  if (r.status < 300 || r.status >= 400) return '';
  try {
    const to = new URL(r.headers.get('location') ?? '', url);
    return ['https:', 'http:'].includes(to.protocol) && to.origin !== url.origin ? to.origin : '';
  } catch { return ''; }
}
const blocked = { status: 'info', value: 'o Cloudflare pediu uma verificação de navegador', advice: 'Não foi possível conferir de fora. O portal pode estar normal no navegador.' };

async function certificate(url) {
  if (url.protocol !== 'https:') return null;
  const until = await new Promise((resolve, reject) => {
    const socket = tls.connect({ host: url.hostname, port: Number(url.port) || 443, servername: url.hostname, timeout: 10000 }, () => {
      const { valid_to: end } = socket.getPeerCertificate();
      socket.end();
      resolve(new Date(end));
    });
    socket.on('error', reject);
    socket.on('timeout', () => { socket.destroy(); reject(Object.assign(new Error(), { name: 'TimeoutError' })); });
  }).catch((error) => networkProblem(error));
  if (typeof until === 'string') return { status: 'critical', value: until, advice: 'O login da Microsoft exige um certificado válido.' };
  const days = Math.floor((until - Date.now()) / 86400000);
  const value = `válido por mais ${days} dias`;
  return days >= 14 ? good(value) : { status: days < 5 ? 'critical' : 'warning', value, advice: 'Confira a renovação automática do certificado na hospedagem ou no Cloudflare.' };
}

async function redirect(url) {
  if (url.protocol !== 'https:' || url.port) return null;
  const r = await request(`http://${url.hostname}/`, { timeout: 10000 });
  return r.status >= 300 && r.status < 400 && (r.headers.get('location') ?? '').startsWith('https://')
    ? good(`HTTP ${r.status}`)
    : { status: 'warning', value: `HTTP ${r.status} sem ir para https`, advice: 'Ative "Always Use HTTPS" no Cloudflare ou o redirecionamento no painel da hospedagem.' };
}

/** "header: value" when a cache answered in place of the site. */
function cached(headers) {
  for (const name of ['x-litespeed-cache', 'cf-cache-status', 'x-cache', 'x-proxy-cache', 'x-wp-super-cache']) {
    if (/^hit/i.test(headers.get(name) ?? '')) return `${name}: ${headers.get(name)}`;
  }
  return '';
}

function page(r) {
  if (challenged(r)) return blocked;
  const out = [];
  const version = r.body.match(/jornada365-tenant-portal\/assets\/[^"']+\?ver=(\d+\.\d+\.\d+)/)?.[1];
  if (r.status !== 200) out.push({ status: 'critical', value: `HTTP ${r.status}`, advice: 'A página inicial não abriu. Confira o endereço e o registro de erros do servidor.' });
  else out.push(r.ms > 1500 ? { status: 'warning', value: `respondeu em ${r.ms} ms`, advice: 'Acima de 1,5 segundo. Confira os recursos do plano de hospedagem e os plugins ativos.' } : good(`respondeu em ${r.ms} ms`));
  if (version) {
    out.push({ id: 'portal_version', label: 'Versão do portal', ...(older(version, RECOMMENDED) ? { status: 'critical', value: version, advice: `Atualize para a versão ${RECOMMENDED} ou superior: ela traz correções de segurança.` } : good(version)) });
  } else if (r.status === 200) {
    out.push({ id: 'portal_version', label: 'Versão do portal', status: 'info', value: 'o portal não está na página inicial', advice: 'Se o portal fica em outra página, informe esse endereço em J365_SITE_URL só para esta verificação.' });
  }
  const policy = r.headers.get('content-security-policy') ?? '';
  const missing = [
    [r.headers.has('strict-transport-security'), 'Strict-Transport-Security'],
    [/frame-ancestors/.test(policy) || r.headers.has('x-frame-options'), 'frame-ancestors ou X-Frame-Options'],
    [r.headers.has('x-content-type-options'), 'X-Content-Type-Options'],
    [r.headers.has('referrer-policy'), 'Referrer-Policy'],
    [policy !== '', 'Content-Security-Policy'],
  ].filter(([ok]) => !ok).map(([, name]) => name);
  out.push({ id: 'security_headers', label: 'Cabeçalhos de segurança', ...(missing.length ? { status: 'warning', value: `faltam: ${missing.join(', ')}`, advice: 'O portal 2.1.0 envia os cabeçalhos dele. Strict-Transport-Security se ativa no Cloudflare (SSL/TLS → Edge Certificates → HSTS).' } : good('completos')) });
  return out;
}

export function older(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] < y[i];
}

/** The page that ends the sign-in: a stored copy of it breaks the login of everybody. */
async function returnPage(get) {
  await get('/j365/auth/spa/');
  const r = await get('/j365/auth/spa/');
  if (challenged(r)) return blocked;
  if (r.status === 404) {
    // A 404 in a page of the portal itself: its routes work, and this one is not used by the single-app model.
    return /jornada365-tenant-portal\/assets\//.test(r.body)
      ? { status: 'info', value: 'HTTP 404, respondido pelo portal', advice: 'Normal quando o portal usa o modelo antigo, de aplicativo único.' }
      : { status: 'critical', value: 'HTTP 404', advice: 'As rotas do portal não estão ativas. No WordPress, abra Configurações → Links permanentes e clique em Salvar.' };
  }
  const hit = cached(r.headers);
  if (hit) return { status: 'critical', value: `veio do cache (${hit})`, advice: 'Em Tenant Jornada365 → Diagnóstico, limpe o cache de página e exclua /j365/ do plugin de cache.' };
  return r.status === 200 ? good('gerada na hora') : { status: 'info', value: `HTTP ${r.status}`, advice: 'Normal quando o portal usa o modelo antigo, de aplicativo único.' };
}

async function collector(get) {
  const r = await get(`${ROUTE}status/run`, { headers: { Accept: 'application/json' } });
  if (challenged(r)) return { ...blocked, status: 'warning', advice: 'O MCP não vai conseguir ler o site. No Cloudflare, crie uma regra com a ação Skip para endereços que começam com /wp-json/wp-abilities/. Se o Bot Fight Mode estiver ligado, a regra não basta: libere o IP deste computador em IP access rules ou desligue-o.' };
  if (r.status === 401 && r.body.includes('j365td_no_credentials')) return good('instalado e protegido');
  return { status: 'info', value: 'não encontrado', advice: 'Instale o plugin Tenant Jornada365 Diagnóstico para registrar falhas e coletar evidências.' };
}

async function users(get) {
  const r = await get('/wp-json/wp/v2/users?per_page=1&_fields=id');
  if (challenged(r)) return blocked;
  const listed = r.status === 200 && /^\s*\[\s*\{/.test(r.body);
  return listed ? { status: 'warning', value: 'qualquer pessoa vê os nomes das contas do WordPress', advice: 'Instale o plugin Stop User Enumeration.' } : good('fechada');
}

async function author(get) {
  const r = await get('/?author=1');
  if (challenged(r)) return blocked;
  return /\/author\/[^/]+/.test(r.headers.get('location') ?? '') ? { status: 'warning', value: 'o endereço /?author=1 revela o login da primeira conta', advice: 'Instale o plugin Stop User Enumeration.' } : good('não aparece');
}

async function xmlrpc(get) {
  const r = await get('/xmlrpc.php');
  if (challenged(r)) return blocked;
  return r.status === 405 ? { status: 'warning', value: 'ativo', advice: 'O portal não usa XML-RPC, e ele aceita tentativas de senha. Bloqueie /xmlrpc.php no Cloudflare ou no painel da hospedagem.' } : good('bloqueado');
}

async function log(get) {
  const r = await get('/wp-content/debug.log', { method: 'HEAD' });
  if (challenged(r)) return blocked;
  return r.status === 200 && !/text\/html/.test(r.headers.get('content-type') ?? '') ? { status: 'critical', value: 'qualquer pessoa pode baixar wp-content/debug.log', advice: 'Apague o arquivo e desligue WP_DEBUG_LOG, ou aponte para um caminho fora da pasta pública.' } : good('não existe ou não é público');
}
