<?php
require __DIR__ . '/lib.php';
use J365TD\Scrubber;

test( 'an address keeps the resource and loses IDs, names and parameters', function () {
	$id = '11111111-2222-3333-4444-555555555555';
	foreach ( [
		"https://graph.microsoft.com/v1.0/users/$id/memberOf?\$select=id&\$filter=mail eq 'maria.silva@contoso.example'" => 'graph /v1.0/users/{…}/memberOf',
		'https://graph.microsoft.com/v1.0/users/maria.silva@contoso.example/licenseDetails'                              => 'graph /v1.0/users/{…}/licenseDetails',
		'https://graph.microsoft.com/beta/domains/contoso.example/federationConfiguration'                               => 'graph /beta/domains/{…}/{…}',
		"https://graph.microsoft.com/v1.0/reports/getOffice365ActiveUserDetail(period='D30')"                            => 'graph /v1.0/reports/getOffice365ActiveUserDetail(…)',
		"https://graph.microsoft.com/v1.0/users/$id/microsoft.graph.delta(token='segredo')"                              => 'graph /v1.0/users/{…}/microsoft.graph.delta(…)',
		'https://graph.microsoft.com/v1.0/users/users%2Fmaria'                                                           => 'graph /v1.0/users/users/{…}',
		"https://login.microsoftonline.com/$id/oauth2/v2.0/token"                                                        => 'login /{…}/oauth2/v2.0/token',
		'https://login.microsoftonline.com/contoso.example/v2.0/.well-known/openid-configuration'                        => 'login /{…}/v2.0/.well-known/openid-configuration',
		"https://outlook.office365.com/adminapi/beta/$id/InvokeCommand"                                                  => 'exchange /adminapi/beta/{…}/InvokeCommand',
		'https://reportsweu.office.com/data/v1.0/download?token=segredo'                                                 => 'microsoft {arquivo}',
		'https://api.github.com/repos/sesantanajr/jornada365-tenant-reports/releases/latest'                             => 'github /repos/{…}/{…}/releases/latest',
		'https://graph.microsoft.com.contoso.example/v1.0/users'                                                         => '',
		'https://contoso.example/v1.0/users'                                                                             => '',
	] as $url => $expected ) {
		same( $expected, Scrubber::address( $url ), $url );
	}
} );

test( 'two resources the portal reads never share one address', function () {
	$id = '11111111-2222-3333-4444-555555555555';
	foreach ( [
		'https://graph.microsoft.com/v1.0/security/incidents?$top=50&$filter=status eq \'active\''   => 'graph /v1.0/security/incidents',
		'https://graph.microsoft.com/v1.0/security/alerts_v2?$top=100'                              => 'graph /v1.0/security/alerts_v2',
		'https://graph.microsoft.com/v1.0/security/attackSimulation/simulations'                    => 'graph /v1.0/security/attackSimulation/simulations',
		'https://graph.microsoft.com/v1.0/admin/serviceAnnouncement/healthOverviews'                => 'graph /v1.0/admin/serviceAnnouncement/healthOverviews',
		'https://graph.microsoft.com/v1.0/admin/sharepoint/settings?$select=sharingCapability'       => 'graph /v1.0/admin/sharepoint/settings',
		"https://graph.microsoft.com/v1.0/copilot/reports/getMicrosoft365CopilotUserCountSummary(period='D28')" => 'graph /v1.0/copilot/reports/getMicrosoft365CopilotUserCountSummary(…)',
		'https://graph.microsoft.com/v1.0/admin/serviceAnnouncement/issues?$filter=isResolved eq false' => 'graph /v1.0/admin/serviceAnnouncement/issues',
		'https://graph.microsoft.com/v1.0/directory/deviceLocalCredentials?$select=id&$top=999'     => 'graph /v1.0/directory/deviceLocalCredentials',
		'https://graph.microsoft.com/v1.0/directory/subscriptions'                                  => 'graph /v1.0/directory/subscriptions',
		'https://graph.microsoft.com/beta/deviceManagement/depOnboardingSettings?$select=id'        => 'graph /beta/deviceManagement/depOnboardingSettings',
		'https://graph.microsoft.com/v1.0/deviceManagement/userExperienceAnalyticsScoreHistory'     => 'graph /v1.0/deviceManagement/userExperienceAnalyticsScoreHistory',
		'https://graph.microsoft.com/v1.0/deviceManagement/userExperienceAnalyticsAppHealthOverview' => 'graph /v1.0/deviceManagement/userExperienceAnalyticsAppHealthOverview',
		// What comes after the name of a resource is still an ID.
		"https://graph.microsoft.com/v1.0/security/incidents/$id"                                   => 'graph /v1.0/security/incidents/{…}',
		"https://graph.microsoft.com/v1.0/directory/deviceLocalCredentials/$id?\$select=credentials" => 'graph /v1.0/directory/deviceLocalCredentials/{…}',
		'https://graph.microsoft.com/v1.0/security/maria'                                           => 'graph /v1.0/security/{…}',
	] as $url => $expected ) {
		same( $expected, Scrubber::address( $url ), $url );
	}
} );

test( 'an answer becomes its status and the code of the error, never its message', function () {
	$graph = '{"error":{"code":"Authorization_RequestDenied","message":"Conta maria.silva@contoso.example"}}';
	$login = '{"error":"invalid_grant","error_description":"AADSTS700082: The refresh token of maria expired. Trace ID: 1"}';
	same( '200', Scrubber::answer_code( 200, $graph ) );
	same( '403 Authorization_RequestDenied', Scrubber::answer_code( 403, $graph ) );
	same( '400 invalid_grant AADSTS700082', Scrubber::answer_code( 400, $login ) );
	same( '500', Scrubber::answer_code( 500, '<html>maria</html>' ) );
	same( '400', Scrubber::answer_code( 400, '{"error":{"code":"Conta maria.silva@contoso.example"}}' ) );
	same( 'cURL 28', Scrubber::network_code( 'cURL error 28: Operation timed out after 1000 ms with maria' ) );
	same( 'rede', Scrubber::network_code( 'maria' ) );
} );

test( 'a PHP message loses everything that could be data', function () {
	same( 'Undefined array key "…"', Scrubber::message( 'Undefined array key "maria.silva@contoso.example"' ) );
	same( 'Failed to open stream … No such file', Scrubber::message( 'Failed to open stream /home/contoso/public_html/x.php No such file' ) );
	same( 'Table "…" doesn"…"', Scrubber::message( "Table 'wp_x' doesn't exist' for query SELECT * FROM users WHERE mail = 'maria'" ) );
	same( 'Token … para …', Scrubber::message( 'Token ' . str_repeat( 'a', 60 ) . ' para maria@contoso.example' ) );
	same( 'primeira linha', Scrubber::message( "primeira linha\nmaria" ) );
	no_secrets( Scrubber::message( 'x: 11111111-2222-3333-4444-555555555555 C:\\sites\\contoso\\a.php' ) );
} );

test( 'a place is a path inside WordPress', function () {
	same( 'jornada365-tenant-portal/includes/x.php:7', Scrubber::place( WP_PLUGIN_DIR . '/jornada365-tenant-portal/includes/x.php', 7 ) );
	same( 'wp-includes/functions.php:1', Scrubber::place( ABSPATH . 'wp-includes/functions.php', 1 ) );
	same( '', Scrubber::place( '/home/contoso/segredo.php', 1 ) );
	ok( Scrubber::is_ours( 'C:\\x\\plugins\\jornada365-tenant-portal\\a.php' ) );
	ok( ! Scrubber::is_ours( '/x/plugins/jornada365-tenant-portal-copia/a.php' ) );
} );

test( 'an organization has the same code every time, and the code depends on the site', function () {
	$a = Scrubber::organization( '11111111-2222-3333-4444-555555555555' );
	ok( preg_match( '/^org-[0-9a-f]{8}$/', $a ), $a );
	same( $a, Scrubber::organization( '11111111-2222-3333-4444-555555555555' ) );
	ok( $a !== Scrubber::organization( '11111111-2222-3333-4444-555555555556' ) );
	$key = get_option( 'j365td_key' );
	update_option( 'j365td_key', 'outro site' );
	ok( $a !== Scrubber::organization( '11111111-2222-3333-4444-555555555555' ) );
	update_option( 'j365td_key', $key );
	same( '', Scrubber::organization( '' ) );
} );
