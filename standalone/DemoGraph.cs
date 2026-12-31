using System.Text.Json;

namespace Jornada365;

// This adapter cannot connect to Graph. Synthetic input exercises the same collectors as live data.
public sealed class DemoGraph : IGraph
{
    private static readonly string[] Departments = ["Engenharia", "Operações", "Pessoas", "Comercial", "Financeiro", "Atendimento"];
    private static readonly string[] First = ["Alice", "Bruno", "Carla", "Davi", "Elisa", "Fábio", "Gabriela", "Heitor", "Iara", "João", "Luana", "Marcos"];
    private static readonly string[] Last = ["Abbott", "Costa", "Vieira", "Nunes", "Araújo", "Lima", "Martins", "Dias", "Moreira", "Ramos", "Campos", "Soares"];
    private static readonly string[] Domains = ["northwind.example", "br.northwind.example", "northwind-office.example", "loja.northwind.example"];
    private static string Person(int n) => First[n % First.Length] + " " + Last[n / First.Length % Last.Length];
    private static string Address(int n) => $"conta{n + 1:000}@northwind.example";
    private static DateTimeOffset Days(int n) => DateTimeOffset.UtcNow.AddDays(n);
    private static JsonElement Json(object obj) => JsonSerializer.SerializeToElement(obj);
    private static IReadOnlyList<JsonElement> Many(int n, Func<int, object> create) =>
        Enumerable.Range(0, n).Select(i => Json(create(i))).ToArray();

    public Task<IReadOnlyList<JsonElement>> ListAsync(string relativePath, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var path = relativePath.Split('?')[0];
        var guest = relativePath.Contains("userType%20eq");
        IReadOnlyList<JsonElement> data = path switch
        {
            "/v1.0/organization" => Many(1, _ => new {
                displayName = "Northwind Traders", createdDateTime = "2018-02-15T08:00:00Z", countryLetterCode = "BR",
                verifiedDomains = Domains.Select((name, i) => new { name, isDefault = i == 0, isInitial = i == 2 }),
                assignedPlans = Enumerable.Range(0, 63).Select(i => new { capabilityStatus = i < 58 ? "Enabled" : i < 61 ? "Warning" : "Suspended" })
            }),
            "/v1.0/users" => Many(guest ? 18 : 144, i => new {
                displayName = Person(i), userPrincipalName = Address(i), accountEnabled = i % 11 != 7,
                userType = i < 18 ? "Guest" : "Member", department = Departments[i % 6], createdDateTime = Days(-100 - 13 * i),
                assignedLicenses = Enumerable.Range(0, i < 18 ? 0 : 1 + i % 3).Select(j => new { skuId = "Demo" + j }),
                onPremisesSyncEnabled = i > 45, externalUserState = i % 5 == 0 ? "PendingAcceptance" : "Accepted",
                externalUserStateChangeDateTime = Days(-15 - 4 * i)
            }),
            "/v1.0/groups" => Many(34, i => new {
                displayName = Departments[i % 6] + $" • Área {i / 6 + 1}", groupTypes = i < 14 ? new[] { "Unified" } :
                    i > 29 ? new[] { "DynamicMembership" } : Array.Empty<string>(),
                securityEnabled = i >= 18, mailEnabled = i < 20, onPremisesSyncEnabled = i >= 24 && i < 29 ? (bool?)true : null,
                isAssignableToRole = i == 20, resourceProvisioningOptions = i < 8 ? new[] { "Team" } : Array.Empty<string>(),
                visibility = i % 4 == 3 ? "Public" : "Private", createdDateTime = Days(-265 - 17 * i)
            }),
            "/v1.0/domains" => Many(Domains.Length, i => new { id = Domains[i], isVerified = true, isDefault = i == 0,
                isInitial = i == 2, authenticationType = i == 1 ? "Federated" : "Managed", supportedServices = new[] { "Email", "OfficeCommunicationsOnline" } }),
            "/v1.0/subscribedSkus" => Many(5, i => new {
                skuPartNumber = new[] { "SPE_E3", "SPE_E5", "Microsoft_365_Copilot", "POWER_BI_PRO", "VISIOCLIENT" }[i],
                capabilityStatus = "Enabled", consumedUnits = new[] { 96, 30, 52, 37, 12 }[i], appliesTo = "User",
                prepaidUnits = new { enabled = new[] { 110, 30, 60, 48, 20 }[i], warning = 0, suspended = 0, lockedOut = 0 }
            }),
            "/v1.0/deviceManagement/managedDevices" => Many(132, i => new {
                deviceName = $"NW-{i + 1:0000}", operatingSystem = i < 72 ? "Windows" : i < 96 ? "macOS" : i < 118 ? "Android" : "iOS",
                osVersion = i < 72 ? i % 3 == 0 ? "10.0.26100" : "10.0.26200" : i < 96 ? "15.4" : i < 118 ? "15" : "18.3",
                complianceState = i % 17 == 4 ? "unknown" : i % 8 == 3 ? "noncompliant" : "compliant",
                managedDeviceOwnerType = i % 7 == 1 ? "personal" : "company", isEncrypted = i % 10 != 7,
                lastSyncDateTime = Days(-(i % 13)), manufacturer = i < 72 ? "Contoso" : i is >= 96 and < 118 ? "Fabrikam" : "Apple",
                model = i < 96 ? "Pro" : "Mobile"
            }),
            "/v1.0/deviceManagement/detectedApps" => Many(26, i => new { displayName = $"Suite {i+1}", publisher = i % 3 == 0 ? "Fabrikam" : "Contoso",
                version = $"2.{i}", deviceCount = 104 - 3 * i, platform = i % 2 == 0 ? "windows" : "macOS", sizeInByte = 1000000L * (i+1) }),
            "/v1.0/deviceManagement/deviceCompliancePolicies" => Many(6, i => new Dictionary<string, object> {
                ["displayName"] = "Conformidade • " + Departments[i], ["@odata.type"] = i % 2 == 0 ? "#microsoft.graph.windows10CompliancePolicy" : "#microsoft.graph.iosCompliancePolicy",
                ["version"] = i+1, ["createdDateTime"] = Days(-700), ["lastModifiedDateTime"] = Days(-3 - i)
            }),
            "/v1.0/deviceAppManagement/mobileApps" => Many(14, i => new { displayName = $"Aplicativo {i+1}", publisher = "Fabrikam",
                publishingState = i == 2 ? "processing" : "published", isAssigned = i < 10, createdDateTime = Days(-300), lastModifiedDateTime = Days(-15 - i) }),
            "/v1.0/reports/authenticationMethods/userRegistrationDetails" => Many(144, i => new {
                userDisplayName = Person(i), userPrincipalName = Address(i), isMfaRegistered = i > 8, isMfaCapable = i > 10, isAdmin = i is 25 or 49,
                isPasswordlessCapable = i > 63, isSsprRegistered = i > 15,
                methodsRegistered = i > 63 ? new[] { "fido2", "microsoftAuthenticatorPush" } : i > 8 ? new[] { "mobilePhone" } : Array.Empty<string>()
            }),
            "/v1.0/roleManagement/directory/roleAssignments" => Many(6, i => new { principalId = $"demo-{i+1}",
                roleDefinitionId = $"role-{i+1}", directoryScopeId = "/", principal = new Dictionary<string, string> { ["displayName"] = Person(i + 22), ["@odata.type"] = "#microsoft.graph.user" },
                roleDefinition = new { displayName = new[] { "Global Reader", "Reports Reader", "Security Reader" }[i%3] } }),
            "/v1.0/identity/conditionalAccess/policies" => Many(12, i => new { displayName = "Acesso • " + Departments[i % 6] + (i < 6 ? " • MFA" : " • Dispositivo"),
                state = i < 8 ? "enabled" : i < 11 ? "enabledForReportingButNotEnforced" : "disabled",
                grantControls = new { builtInControls = new[] { i < 6 ? "mfa" : "compliantDevice" } }, createdDateTime = Days(-100 - i), modifiedDateTime = Days(-8) }),
            "/v1.0/identityProtection/riskyUsers" => Many(5, i => new { userDisplayName = Person(i + 40), userPrincipalName = Address(i + 40),
                riskState = "atRisk", riskLevel = i == 0 ? "high" : i < 3 ? "medium" : "low", riskLastUpdatedDateTime = Days(-i), isDeleted = false, isProcessing = false }),
            "/v1.0/auditLogs/directoryAudits" => Many(39, i => new { activityDateTime = Days(0).AddMinutes(-15 * (i + 1)),
                activityDisplayName = new[] { "Update user", "Add member to group", "Update application" }[i%3],
                category = new[] { "UserManagement", "GroupManagement", "ApplicationManagement" }[i%3], result = i % 13 == 12 ? "failure" : "success" }),
            "/v1.0/security/incidents" => Many(9, i => new { id = (500+i).ToString(), displayName = $"Evento de demonstração {i+1}",
                severity = i < 1 ? "high" : i < 4 ? "medium" : "low", status = i < 4 ? "active" : "resolved", createdDateTime = Days(-(i%6)), lastUpdateDateTime = Days(0) }),
            "/v1.0/admin/serviceAnnouncement/healthOverviews" => Many(6, i => new {
                service = new[] { "Exchange Online", "Microsoft Teams", "SharePoint Online", "Microsoft Intune", "Microsoft Entra", "OneDrive" }[i],
                status = i == 2 ? "serviceDegradation" : "serviceOperational" }),
            "/v1.0/applications" => Many(10, i => new { displayName = $"Integração {i + 1}", appId = $"app-{i}", signInAudience = "AzureADMyOrg",
                passwordCredentials = new[] { new { endDateTime = Days(24*i-16) } }, keyCredentials = Array.Empty<object>() }),
            "/v1.0/servicePrincipals/microsoft.graph.agentIdentity" => Many(6, i => new { displayName = "Agente • " + Departments[i],
                id = $"10000000-1111-2222-3333-{i+1:000000000000}", accountEnabled = i != 5, createdDateTime = Days(-45 - i), agentIdentityBlueprintId = "demo-blueprint" }),
            _ when path.EndsWith("/appRoleAssignedTo", StringComparison.Ordinal) => Many(4, i => new {
                principalDisplayName = "Agente • " + Departments[i], principalType = "ServicePrincipal", principalId = $"10000000-1111-2222-3333-{i+1:000000000000}", resourceId = "d8631a5a-74f7-4798-b327-a45b5b2cb381",
                appRoleId = "dd6fa7f4-d9c9-47e4-922e-135a37988e04", createdDateTime = Days(-45 - i) }),
            "/v1.0/security/secureScores" => [Json(Score())],
            _ => throw new InvalidOperationException("Demonstração sem fonte para " + path)
        };
        return Task.FromResult(data);
    }

    private static object Score() => new { currentScore = 321.2, maxScore = 423, createdDateTime = Days(-1),
        controlScores = new[] { new { controlName = "MFA", controlCategory = "Identity", score = 8.0, description = "MFA para usuários" },
        new { controlName = "DeviceCompliance", controlCategory = "Device", score = 6.5, description = "Conformidade" } } };

    public Task<JsonElement> GetAsync(string relativePath, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var uri = relativePath.Split('?')[0];
        var payload = uri switch
        {
            "/v1.0/policies/authenticationMethodsPolicy" => Json(new { policyMigrationState = "migrationComplete",
                authenticationMethodConfigurations = new[] { "Fido2", "MicrosoftAuthenticator", "Sms" }.Select((id,i) =>
                new { id, state = i == 2 ? "disabled" : "enabled", includeTargets = new[] { new { id = "all_users" } }, excludeTargets = Array.Empty<object>() }) }),
            "/v1.0/security/secureScores" => Json(new { value = new[] { Score() } }),
            _ when uri.StartsWith("/v1.0/servicePrincipals", StringComparison.Ordinal) => Json(new {
                id = "d8631a5a-74f7-4798-b327-a45b5b2cb381", appRoles = new[] { new { id = "dd6fa7f4-d9c9-47e4-922e-135a37988e04", value = "AiEnterpriseInteraction.Read.All", isEnabled = true } } }),
            _ => throw new InvalidOperationException("Demonstração sem fonte para " + uri)
        };
        return Task.FromResult(payload);
    }

    public Task<string> CsvAsync(string relativePath, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        return Task.FromResult("Report Refresh Date,Report Period,Any App Enabled Users,Any App Active Users,Microsoft Teams Enabled Users,Microsoft Teams Active Users,Word Enabled Users,Word Active Users,Copilot Chat Enabled Users,Copilot Chat Active Users,Excel Enabled Users,Excel Active Users,PowerPoint Enabled Users,PowerPoint Active Users,Outlook Enabled Users,Outlook Active Users\r\n"
            + DateTime.UtcNow.AddDays(-2).ToString("yyyy-MM-dd") + ",28,52,43,52,31,52,22,52,38,52,24,52,13,52,26");
    }
}
