import { challenged, networkProblem, request } from './http.js';

export const ROUTE = '/wp-json/wp-abilities/v1/abilities/jornada365-diagnostics/';
const PAGE = 'Tenant Jornada365 → Falhas e evidências → MCP e evidências';

/** Reads the diagnostics plugin of the configured site. Read-only: the only method used is GET. */
export function portal(config) {
  return {
    async read(name, input = {}) {
      if (config.problem) throw new Error(config.problem);
      if (!config.user || !config.password) {
        throw new Error(`Falta o acesso ao site. No WordPress, abra ${PAGE}, clique em "Criar acesso para o MCP" e informe J365_USER e J365_APP_PASSWORD na configuração. Sem acesso, só a ferramenta verificar_portal funciona.`);
      }
      const url = new URL(`${config.site}${ROUTE}${name}/run`);
      for (const [key, value] of Object.entries(input)) {
        if (value !== undefined && value !== '') url.searchParams.set(`input[${key}]`, String(value));
      }
      let answer;
      try {
        answer = await request(url, {
          timeout: 60000,
          headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${config.user}:${config.password}`).toString('base64')}` },
        });
      } catch (error) {
        throw new Error(networkProblem(error));
      }
      return understand(answer);
    },
  };
}

/** The data, or an error that says what to do. */
export function understand(r) {
  let data;
  try { data = JSON.parse(r.body); } catch { /* a page instead of data */ }
  if (r.status === 200 && data && typeof data === 'object' && 'period_days' in data) return data;

  const code = typeof data?.code === 'string' && /^[a-z0-9_]{1,60}$/i.test(data.code) ? data.code : '';
  if (challenged(r)) {
    throw new Error(`O Cloudflare pediu uma verificação de navegador e o pedido não chegou ao site. No Cloudflare, em Security → Security rules, crie uma custom rule com a ação Skip para: (starts_with(http.request.uri.path, "${ROUTE}")). Ela não vale para o Bot Fight Mode, do plano gratuito: se ele estiver ligado, crie uma IP access rule com a ação Allow para o IP deste computador, ou desligue-o em Security → Settings.`);
  }
  if (r.status >= 300 && r.status < 400) {
    const to = (() => { try { return new URL(r.headers.get('location') ?? '').origin; } catch { return 'outro endereço'; } })();
    throw new Error(`O site redirecionou para ${to}. A senha não foi enviada para lá. Se esse for o endereço certo do site, corrija J365_SITE_URL.`);
  }
  const reasons = {
    j365td_no_credentials: 'O site não recebeu a senha: o servidor descarta o cabeçalho Authorization. No WordPress, abra Configurações → Links permanentes e clique em Salvar. Se continuar, peça à hospedagem para liberar esse cabeçalho (CGIPassAuth On).',
    j365td_wrong_credentials: `Usuário ou senha de aplicativo incorretos. Crie uma nova senha em ${PAGE}.`,
    rest_ability_cannot_execute: `Esta conta não tem permissão para ler o diagnóstico. Use a conta criada em ${PAGE}.`,
    rest_ability_not_found: 'O plugin Tenant Jornada365 Diagnóstico não está ativo neste site, ou está desatualizado.',
    rest_no_route: 'O site não tem a API necessária. Confira se o WordPress é 6.9 ou superior e se o plugin Tenant Jornada365 Diagnóstico está ativo.',
    rest_disabled: 'Um plugin de segurança desativou a API REST do WordPress.',
  };
  if (reasons[code]) throw new Error(reasons[code]);
  // WordPress itself refused the credentials: the diagnostics plugin, which answers in its own words, did not run.
  if (r.status === 401 && ['invalid_username', 'invalid_email', 'incorrect_password', 'application_passwords_disabled_for_user'].includes(code)) {
    throw new Error(`O WordPress não aceitou o usuário ou a senha de aplicativo (${code}). Confira J365_USER e J365_APP_PASSWORD, e se o plugin Tenant Jornada365 Diagnóstico está ativo: quando ele é desinstalado, a conta do MCP é removida junto. Um acesso novo se cria em ${PAGE}.`);
  }
  if (code && data?.data?.status === 400) throw new Error(`O site recusou os parâmetros do pedido (${code}).`);
  if (r.status === 503) throw new Error('O site está em manutenção ou sobrecarregado (HTTP 503). Tente de novo em alguns minutos.');
  if (r.status >= 500) throw new Error(`O site teve um erro interno (HTTP ${r.status}). Veja o registro de erros do PHP no painel da hospedagem.`);
  if (!data) throw new Error(`O site respondeu uma página em vez de dados (HTTP ${r.status}). Um cache, um firewall ou um plugin de segurança pode estar no meio.`);
  throw new Error(`O site recusou o pedido (HTTP ${r.status}${code ? `, ${code}` : ''}). Confira se um plugin de segurança bloqueia a API REST.`);
}
