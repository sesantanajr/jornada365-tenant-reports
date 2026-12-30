//! Reference tables: MITRE ATT&CK techniques, hunting queries, sources, domains and attack paths.

use crate::rules::{Severity, L};

pub struct Technique {
    pub id: &'static str,
    pub name: &'static str,
    pub tactic: &'static str,
}

/// Technique names stay in English, as ATT&CK publishes them. Each technique is filed under the
/// tactic it most often serves in a cloud tenant.
pub static TECHNIQUES: &[Technique] = &[
    Technique { id: "T1566", name: "Phishing", tactic: "initial-access" },
    Technique { id: "T1566.002", name: "Phishing: Spearphishing Link", tactic: "initial-access" },
    Technique { id: "T1078.004", name: "Valid Accounts: Cloud Accounts", tactic: "initial-access" },
    Technique { id: "T1078.002", name: "Valid Accounts: Domain Accounts", tactic: "initial-access" },
    Technique { id: "T1098", name: "Account Manipulation", tactic: "persistence" },
    Technique { id: "T1098.001", name: "Account Manipulation: Additional Cloud Credentials", tactic: "persistence" },
    Technique { id: "T1098.005", name: "Account Manipulation: Device Registration", tactic: "persistence" },
    Technique { id: "T1136.003", name: "Create Account: Cloud Account", tactic: "persistence" },
    Technique { id: "T1556.006", name: "Modify Authentication Process: Multi-Factor Authentication", tactic: "persistence" },
    Technique { id: "T1098.003", name: "Account Manipulation: Additional Cloud Roles", tactic: "privilege-escalation" },
    Technique { id: "T1484.002", name: "Domain or Tenant Policy Modification: Trust Modification", tactic: "privilege-escalation" },
    Technique { id: "T1078.003", name: "Valid Accounts: Local Accounts", tactic: "privilege-escalation" },
    Technique { id: "T1110", name: "Brute Force", tactic: "credential-access" },
    Technique { id: "T1110.003", name: "Brute Force: Password Spraying", tactic: "credential-access" },
    Technique { id: "T1110.004", name: "Brute Force: Credential Stuffing", tactic: "credential-access" },
    Technique { id: "T1111", name: "Multi-Factor Authentication Interception", tactic: "credential-access" },
    Technique { id: "T1528", name: "Steal Application Access Token", tactic: "credential-access" },
    Technique { id: "T1539", name: "Steal Web Session Cookie", tactic: "credential-access" },
    Technique { id: "T1557", name: "Adversary-in-the-Middle", tactic: "credential-access" },
    Technique { id: "T1087.004", name: "Account Discovery: Cloud Account", tactic: "discovery" },
    Technique { id: "T1021", name: "Remote Services", tactic: "lateral-movement" },
    Technique { id: "T1550.001", name: "Use Alternate Authentication Material: Application Access Token", tactic: "lateral-movement" },
    Technique { id: "T1114.002", name: "Email Collection: Remote Email Collection", tactic: "collection" },
    Technique { id: "T1530", name: "Data from Cloud Storage", tactic: "collection" },
    Technique { id: "T1567", name: "Exfiltration Over Web Service", tactic: "exfiltration" },
    Technique { id: "T1567.002", name: "Exfiltration Over Web Service: Exfiltration to Cloud Storage", tactic: "exfiltration" },
];

pub static TACTICS: &[(&str, L)] = &[
    ("initial-access", L("Acesso inicial", "Initial Access", "Acceso inicial")),
    ("persistence", L("Persistência", "Persistence", "Persistencia")),
    ("privilege-escalation", L("Escalação de privilégio", "Privilege Escalation", "Escalada de privilegios")),
    ("credential-access", L("Acesso a credenciais", "Credential Access", "Acceso a credenciales")),
    ("discovery", L("Descoberta", "Discovery", "Descubrimiento")),
    ("lateral-movement", L("Movimento lateral", "Lateral Movement", "Movimiento lateral")),
    ("collection", L("Coleta", "Collection", "Recopilación")),
    ("exfiltration", L("Exfiltração", "Exfiltration", "Exfiltración")),
];

pub static DOMAINS: &[(&str, L)] = &[
    ("identity", L("Identidade", "Identity", "Identidad")),
    ("apps", L("Aplicativos", "Applications", "Aplicaciones")),
    ("devices", L("Dispositivos", "Devices", "Dispositivos")),
    ("data", L("Dados", "Data", "Datos")),
    ("detection", L("Detecção e resposta", "Detection and response", "Detección y respuesta")),
];

/// Where each fact comes from. The portal says why a source was not read.
pub static SOURCES: &[(&str, L)] = &[
    ("ca", L("Políticas de Acesso Condicional", "Conditional Access policies", "Políticas de Acceso Condicional")),
    ("mfa", L("Registro de métodos de autenticação", "Authentication methods registration", "Registro de métodos de autenticación")),
    ("authMethods", L("Política de métodos de autenticação", "Authentication methods policy", "Política de métodos de autenticación")),
    ("roles", L("Funções administrativas", "Administrative roles", "Roles administrativos")),
    ("pim", L("Atribuições elegíveis (PIM)", "Eligible assignments (PIM)", "Asignaciones elegibles (PIM)")),
    ("directory", L("Contas por trás dos grupos e das funções", "Accounts behind the groups and the roles", "Cuentas detrás de los grupos y de los roles")),
    ("riskyUsers", L("Usuários em risco (Identity Protection)", "Risky users (Identity Protection)", "Usuarios en riesgo (Identity Protection)")),
    ("authorization", L("Política de autorização do diretório", "Directory authorization policy", "Política de autorización del directorio")),
    ("domains", L("Domínios", "Domains", "Dominios")),
    ("sync", L("Sincronização com o AD local", "Synchronization with on-premises AD", "Sincronización con el AD local")),
    ("apps", L("Aplicativos e permissões", "Applications and permissions", "Aplicaciones y permisos")),
    ("intune", L("Configuração do serviço do Intune", "Intune service configuration", "Configuración del servicio de Intune")),
    ("laps", L("Windows LAPS", "Windows LAPS", "Windows LAPS")),
    ("sharepoint", L("Configurações do SharePoint", "SharePoint settings", "Configuración de SharePoint")),
    ("defender", L("Incidentes do Microsoft Defender XDR", "Microsoft Defender XDR incidents", "Incidentes de Microsoft Defender XDR")),
    ("secureScore", L("Microsoft Secure Score", "Microsoft Secure Score", "Microsoft Secure Score")),
    ("simulations", L("Simulações de ataque", "Attack simulations", "Simulaciones de ataque")),
    ("signIns", L("Logs de entrada", "Sign-in logs", "Registros de inicio de sesión")),
];

/// Starting points for hunting in Microsoft Sentinel. Tables: SigninLogs, AuditLogs, OfficeActivity.
/// Each one must be reviewed in the customer's workspace before it becomes a rule.
pub fn kql(key: &str) -> &'static str {
    match key {
        "spray" => "SigninLogs\n| where TimeGenerated > ago(7d)\n| where ResultType in (\"50126\", \"50053\")\n| summarize Users = dcount(UserPrincipalName), Attempts = count() by IPAddress, bin(TimeGenerated, 1h)\n| where Users >= 10\n| order by Users desc",
        "legacy" => "SigninLogs\n| where TimeGenerated > ago(30d)\n| where isnotempty(ClientAppUsed) and ClientAppUsed !in (\"Browser\", \"Mobile Apps and Desktop clients\")\n| summarize SignIns = count(), Succeeded = countif(ResultType == \"0\") by UserPrincipalName, ClientAppUsed, AppDisplayName\n| order by Succeeded desc",
        "devicecode" => "SigninLogs\n| where TimeGenerated > ago(30d)\n| where AuthenticationProtocol == \"deviceCode\"\n| summarize SignIns = count() by UserPrincipalName, AppDisplayName, IPAddress, ResultType\n| order by SignIns desc",
        "risky" => "SigninLogs\n| where TimeGenerated > ago(14d)\n| where RiskLevelDuringSignIn in (\"medium\", \"high\")\n| project TimeGenerated, UserPrincipalName, IPAddress, Location, AppDisplayName, RiskLevelDuringSignIn, RiskState, ConditionalAccessStatus, ResultType\n| order by TimeGenerated desc",
        "capolicy" => "AuditLogs\n| where TimeGenerated > ago(30d)\n| where OperationName in (\"Add conditional access policy\", \"Update conditional access policy\", \"Delete conditional access policy\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), Policy = tostring(TargetResources[0].displayName), Result\n| order by TimeGenerated desc",
        "mfareg" => "AuditLogs\n| where TimeGenerated > ago(14d)\n| where OperationName has \"registered security info\"\n| project TimeGenerated, OperationName, User = tostring(TargetResources[0].userPrincipalName), Actor = tostring(InitiatedBy.user.userPrincipalName), ResultDescription\n| order by TimeGenerated desc",
        "roles" => "AuditLogs\n| where TimeGenerated > ago(30d)\n| where OperationName in (\"Add member to role\", \"Add eligible member to role\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), Target = tostring(TargetResources[0].userPrincipalName), Details = TargetResources[0].modifiedProperties\n| order by TimeGenerated desc",
        "spcreds" => "AuditLogs\n| where TimeGenerated > ago(30d)\n| where OperationName has_any (\"service principal credentials\", \"Certificates and secrets management\", \"app role assignment to service principal\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), Target = tostring(TargetResources[0].displayName), Result\n| order by TimeGenerated desc",
        "consent" => "AuditLogs\n| where TimeGenerated > ago(30d)\n| where OperationName in (\"Consent to application\", \"Add delegated permission grant\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), App = tostring(TargetResources[0].displayName), Result\n| order by TimeGenerated desc",
        "guests" => "AuditLogs\n| where TimeGenerated > ago(30d)\n| where OperationName in (\"Invite external user\", \"Redeem external user invite\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), Guest = tostring(TargetResources[0].userPrincipalName), Result\n| order by TimeGenerated desc",
        "federation" => "AuditLogs\n| where TimeGenerated > ago(90d)\n| where OperationName in (\"Set domain authentication\", \"Set federation settings on domain\", \"Add unverified domain\", \"Verify domain\")\n| project TimeGenerated, OperationName, Actor = tostring(InitiatedBy.user.userPrincipalName), Domain = tostring(TargetResources[0].displayName), Result\n| order by TimeGenerated desc",
        "unmanaged" => "SigninLogs\n| where TimeGenerated > ago(14d)\n| where ResultType == \"0\"\n| extend Managed = tostring(DeviceDetail.isManaged), Compliant = tostring(DeviceDetail.isCompliant)\n| where Managed != \"true\" and Compliant != \"true\"\n| summarize SignIns = count() by UserPrincipalName, AppDisplayName\n| order by SignIns desc",
        "anonlinks" => "OfficeActivity\n| where TimeGenerated > ago(30d)\n| where Operation in (\"AnonymousLinkCreated\", \"AnonymousLinkUsed\", \"SharingInvitationCreated\")\n| summarize Events = count() by Operation, UserId, Site_Url\n| order by Events desc",
        _ => "",
    }
}

/// One step of an attack path. With no rule, the step is what the attacker brings: a premise.
/// With rules, the step is open when any of them is exposed.
pub struct Step {
    pub text: L,
    pub rules: &'static [&'static str],
}

pub struct Path {
    pub id: &'static str,
    pub severity: Severity,
    pub title: L,
    pub outcome: L,
    pub cut: L,
    pub steps: &'static [Step],
}

pub static PATHS: &[Path] = &[
    Path {
        id: "spray", severity: Severity::Critical,
        title: L("Pulverização de senhas até os dados", "Password spray to the data", "Pulverización de contraseñas hasta los datos"),
        outcome: L("Leitura de e-mail e arquivos com uma conta legítima, a partir de qualquer computador.",
            "Mail and files read with a legitimate account, from any computer.",
            "Lectura de correo y archivos con una cuenta legítima, desde cualquier equipo."),
        cut: L("Exigir MFA de todos e bloquear a autenticação legada fecha a entrada.",
            "Requiring MFA from all and blocking legacy authentication closes the way in.",
            "Exigir MFA a todos y bloquear la autenticación heredada cierra la entrada."),
        steps: &[
            Step { text: L("O atacante testa senhas comuns em muitas contas", "The attacker tries common passwords on many accounts", "El atacante prueba contraseñas comunes en muchas cuentas"), rules: &[] },
            Step { text: L("Uma senha certa basta, sem segundo fator", "One right password is enough, with no second factor", "Una contraseña correcta basta, sin segundo factor"), rules: &["mfa-all", "legacy-auth"] },
            Step { text: L("O acesso vale em um computador que não é da empresa", "Access works on a computer that is not the company's", "El acceso sirve en un equipo que no es de la empresa"), rules: &["compliant-device"] },
        ],
    },
    Path {
        id: "aitm", severity: Severity::Critical,
        title: L("Phishing com página intermediária até o administrador", "Adversary-in-the-middle phishing to the administrator", "Phishing con página intermedia hasta el administrador"),
        outcome: L("Controle do tenant com a sessão roubada de um administrador.",
            "Control of the tenant with the stolen session of an administrator.",
            "Control del tenant con la sesión robada de un administrador."),
        cut: L("Exigir autenticação resistente a phishing dos administradores torna a página falsa inútil.",
            "Requiring phishing-resistant authentication from administrators makes the fake page useless.",
            "Exigir autenticación resistente a phishing a los administradores vuelve inútil la página falsa."),
        steps: &[
            Step { text: L("Um administrador abre o link de uma página falsa de entrada", "An administrator opens the link of a fake sign-in page", "Un administrador abre el enlace de una página falsa de inicio de sesión"), rules: &[] },
            Step { text: L("Senha e MFA são repassados e a sessão é roubada", "Password and MFA are relayed and the session is stolen", "La contraseña y el MFA se reenvían y la sesión es robada"), rules: &["phishing-resistant-admins"] },
            Step { text: L("A sessão funciona no computador do atacante", "The session works on the attacker's computer", "La sesión funciona en el equipo del atacante"), rules: &["compliant-device"] },
            Step { text: L("O privilégio já está ligado, sem ativação nem aprovação", "The privilege is already on, with no activation or approval", "El privilegio ya está activo, sin activación ni aprobación"), rules: &["standing-access", "global-admins"] },
        ],
    },
    Path {
        id: "device-code", severity: Severity::High,
        title: L("Phishing por código de dispositivo", "Device code phishing", "Phishing por código de dispositivo"),
        outcome: L("Tokens de longa duração de um usuário, obtidos com o MFA da própria vítima.",
            "Long-lived tokens of a user, obtained with the victim's own MFA.",
            "Tokens de larga duración de un usuario, obtenidos con el MFA de la propia víctima."),
        cut: L("Bloquear o fluxo de código de dispositivo no Acesso Condicional fecha o caminho.",
            "Blocking the device code flow in Conditional Access closes the path.",
            "Bloquear el flujo de código de dispositivo en el Acceso Condicional cierra el camino."),
        steps: &[
            Step { text: L("A vítima recebe um código verdadeiro e um pretexto", "The victim receives a real code and a pretext", "La víctima recibe un código real y un pretexto"), rules: &[] },
            Step { text: L("O tenant aceita o fluxo de código de dispositivo", "The tenant accepts the device code flow", "El tenant acepta el flujo de código de dispositivo"), rules: &["device-code"] },
            Step { text: L("Nada reage à entrada anômala", "Nothing reacts to the anomalous sign-in", "Nada reacciona al inicio de sesión anómalo"), rules: &["risk-sign-in"] },
        ],
    },
    Path {
        id: "consent", severity: Severity::High,
        title: L("Aplicativo malicioso aceito pelo usuário", "Malicious application accepted by the user", "Aplicación maliciosa aceptada por el usuario"),
        outcome: L("Leitura contínua de e-mail e arquivos por um aplicativo, que sobrevive à troca de senha.",
            "Continuous reading of mail and files by an application, which survives the password change.",
            "Lectura continua de correo y archivos por una aplicación, que sobrevive al cambio de contraseña."),
        cut: L("Limitar o consentimento a editores verificados e permissões de baixo impacto fecha a entrada.",
            "Limiting consent to verified publishers and low-impact permissions closes the way in.",
            "Limitar el consentimiento a editores verificados y permisos de bajo impacto cierra la entrada."),
        steps: &[
            Step { text: L("A vítima recebe um link de consentimento", "The victim receives a consent link", "La víctima recibe un enlace de consentimiento"), rules: &[] },
            Step { text: L("O usuário pode aceitar qualquer aplicativo", "The user can accept any application", "El usuario puede aceptar cualquier aplicación"), rules: &["user-consent"] },
            Step { text: L("A conta registra um aplicativo próprio para permanecer", "The account registers an application of its own to stay", "La cuenta registra una aplicación propia para permanecer"), rules: &["app-registration"] },
        ],
    },
    Path {
        id: "app-admin", severity: Severity::Critical,
        title: L("De um segredo de aplicativo a Global Administrator", "From an application secret to Global Administrator", "De un secreto de aplicación a Global Administrator"),
        outcome: L("Controle total do diretório sem senha de usuário e sem MFA.",
            "Full control of the directory with no user password and no MFA.",
            "Control total del directorio sin contraseña de usuario y sin MFA."),
        cut: L("Retirar as permissões e funções de nível 0 dos aplicativos que não precisam delas.",
            "Remove the tier 0 permissions and roles from the applications that do not need them.",
            "Quitar los permisos y roles de nivel 0 a las aplicaciones que no los necesitan."),
        steps: &[
            Step { text: L("O segredo de um aplicativo vaza de um repositório, estação ou fornecedor", "An application secret leaks from a repository, workstation or vendor", "El secreto de una aplicación se filtra desde un repositorio, equipo o proveedor"), rules: &[] },
            Step { text: L("O aplicativo pode se dar qualquer função ou permissão", "The application can give itself any role or permission", "La aplicación puede darse cualquier rol o permiso"), rules: &["app-tier0", "privileged-service-principals"] },
        ],
    },
    Path {
        id: "on-premises", severity: Severity::High,
        title: L("Do Active Directory local para a nuvem", "From the on-premises Active Directory to the cloud", "Del Active Directory local a la nube"),
        outcome: L("Um ataque à rede interna vira controle do Microsoft 365.",
            "An attack on the internal network becomes control of Microsoft 365.",
            "Un ataque a la red interna se convierte en control de Microsoft 365."),
        cut: L("Manter os administradores somente na nuvem e proteger a sincronização separa os dois ambientes.",
            "Keeping administrators cloud-only and protecting synchronization separates the two environments.",
            "Mantener a los administradores solo en la nube y proteger la sincronización separa ambos entornos."),
        steps: &[
            Step { text: L("O atacante domina o Active Directory local", "The attacker owns the on-premises Active Directory", "El atacante domina el Active Directory local"), rules: &[] },
            Step { text: L("Uma conta ou confiança local vale como administrador na nuvem", "An on-premises account or trust counts as administrator in the cloud", "Una cuenta o confianza local vale como administrador en la nube"), rules: &["admins-synced", "hard-match", "federation"] },
        ],
    },
    Path {
        id: "guest", severity: Severity::Medium,
        title: L("De convidado a vazamento de dados", "From guest to data leak", "De invitado a fuga de datos"),
        outcome: L("Reconhecimento do diretório e saída de arquivos por links sem identidade.",
            "Reconnaissance of the directory and files leaving through links with no identity.",
            "Reconocimiento del directorio y salida de archivos por vínculos sin identidad."),
        cut: L("Restringir o acesso de convidados ao diretório e desativar links anônimos.",
            "Restrict guest access to the directory and turn off anonymous links.",
            "Restringir el acceso de invitados al directorio y desactivar los vínculos anónimos."),
        steps: &[
            Step { text: L("Uma conta de convidado é comprometida no tenant de origem", "A guest account is compromised in its home tenant", "Una cuenta de invitado es comprometida en su tenant de origen"), rules: &[] },
            Step { text: L("O convidado enxerga usuários, grupos e administradores", "The guest sees users, groups and administrators", "El invitado ve usuarios, grupos y administradores"), rules: &["guest-access"] },
            Step { text: L("O convidado traz outras contas ou repassa o que recebeu", "The guest brings other accounts or passes on what it received", "El invitado trae otras cuentas o reenvía lo que recibió"), rules: &["guest-invite", "resharing"] },
            Step { text: L("Os arquivos saem por link anônimo", "The files leave through an anonymous link", "Los archivos salen por un vínculo anónimo"), rules: &["anyone-links"] },
        ],
    },
    Path {
        id: "lateral", severity: Severity::Medium,
        title: L("De um computador para os outros", "From one computer to the others", "De un equipo a los demás"),
        outcome: L("Um computador comprometido vira vários, até chegar a uma sessão privilegiada.",
            "One compromised computer becomes many, until a privileged session is reached.",
            "Un equipo comprometido se convierte en muchos, hasta llegar a una sesión privilegiada."),
        cut: L("O Windows LAPS dá a cada computador uma senha local única e rotativa.",
            "Windows LAPS gives each computer a unique, rotating local password.",
            "Windows LAPS da a cada equipo una contraseña local única y rotativa."),
        steps: &[
            Step { text: L("Um computador é comprometido e a senha local é extraída", "A computer is compromised and the local password is extracted", "Un equipo es comprometido y se extrae la contraseña local"), rules: &[] },
            Step { text: L("A mesma senha local abre os outros computadores", "The same local password opens the other computers", "La misma contraseña local abre los demás equipos"), rules: &["laps"] },
        ],
    },
];
