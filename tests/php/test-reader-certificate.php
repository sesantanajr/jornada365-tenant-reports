<?php
/** Temporary self-signed test fixtures. No PEM is written to disk and HTTP is mocked. */
require __DIR__ . '/lib.php';
use J365TP\{Client_Credential, Graph_Exception, Jwt, Report_Identity, Tenant_Repository};

function reader_pair( int $bits = 2048, int $days = 1 ): array {
	$file = tempnam( sys_get_temp_dir(), 'j365' );
	try {
		// Make the synthetic fixture independent of the host's OpenSSL defaults.
		file_put_contents( $file, "[req]\ndistinguished_name = dn\n[dn]\n" );
		$cfg = [ 'config' => $file, 'private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => $bits, 'digest_alg' => 'sha256' ];
		$key = openssl_pkey_new( $cfg );
		$csr = openssl_csr_new( [ 'commonName' => 'reader.test.example' ], $key, $cfg );
		$cert = openssl_csr_sign( $csr, null, $key, $days, $cfg );
		ok( openssl_x509_export( $cert, $certificate ) );
		ok( openssl_pkey_export( $key, $private, null, $cfg ) );
		return [ $certificate, $private ];
	} finally {
		unlink( $file );
	}
}

function reader_pem( string $cert, string $key ): void {
	putenv( 'J365TP_TEST_READER_CERT=' . $cert );
	putenv( 'J365TP_TEST_READER_KEY=' . $key );
}

function reader_rejected( Report_Identity $identity ): void {
	try {
		$identity->token( true );
	} catch ( Graph_Exception $e ) {
		same( 'report_identity', $e->graph_code() );
		same( null, $e->getPrevious() );
		foreach ( [ 'BEGIN', 'J365TP_', 'openssl', 'synthetic-detail' ] as $text ) {
			ok( ! str_contains( $e->getMessage(), $text ) );
		}
		return;
	}
	throw new RuntimeException( 'unexpected certificate acceptance' );
}

$client = guid( 'confidential test reader' );
$config = [
	'client_id' => $client, 'reports' => [ 'domains' ], 'readers' => [ OID ],
	'cert_env' => 'J365TP_TEST_READER_CERT', 'key_env' => 'J365TP_TEST_READER_KEY', 'exclusive' => true,
];
define( 'J365TP_REPORT_APPS', [
	TENANT => $config,
	guid( 'mixed' ) => [ 'secret_env' => 'J365TP_TEST_READER_SECRET' ] + $config,
	guid( 'no key' ) => array_diff_key( $config, [ 'key_env' => true ] ),
	guid( 'no cert' ) => array_diff_key( $config, [ 'cert_env' => true ] ),
	guid( 'bad name' ) => [ 'key_env' => 'OTHER_KEY' ] + $config,
	guid( 'inline PEM' ) => [ 'cert_env' => '-----BEGIN CERTIFICATE-----' ] + $config,
	guid( 'one variable' ) => [ 'key_env' => $config['cert_env'] ] + $config,
] );
Tenant_Repository::register_app( TENANT, APP_ID, guid( 'interactive' ), 'admin@contoso.example', 'auto' );
$identity = Report_Identity::for_session( [ 'roles' => [ [ 'id' => 'f2ef992c-3afb-46b9-b7cf-a126ee74c451' ] ] ] + session(), 'domains' );

test( 'certificate and key variables are a pair, exclusive of a secret and limited to local names', static function () {
	same( [ 'domains' ], Report_Identity::exclusive( TENANT ) );
	foreach ( array_keys( J365TP_REPORT_APPS ) as $id ) {
		if ( TENANT !== $id ) {
			same( [], Report_Identity::exclusive( $id ) );
		}
	}
} );

test( 'the existing PS256 helper signs for the reporting client and exact tenant token endpoint', static function () use ( $identity, $client ) {
	[ $cert, $key ] = reader_pair();
	reader_pem( $cert, $key );
	$seen = [];
	$GLOBALS['http'] = static function ( $method, $url, $args ) use ( &$seen ) {
		$seen[] = [ $method, $url, $args ];
		return http( 200, [ 'access_token' => 'synthetic-access', 'expires_in' => 3600 ] );
	};
	$options = $GLOBALS['options'];
	same( [ 'enabled' => 1, 'invalid' => count( J365TP_REPORT_APPS ) - 1 ], Report_Identity::summary() );
	same( 0, count( $seen ) );
	same( 'synthetic-access', $identity->token() );
	same( 'synthetic-access', $identity->token() );
	same( 'synthetic-access', $identity->token( true ) );
	same( 2, count( $seen ) );
	$ids = [];
	foreach ( $seen as [ $method, $url, $args ] ) {
		same( 'POST', $method );
		same( 'https://login.microsoftonline.com/' . TENANT . '/oauth2/v2.0/token', $url );
		same( 0, $args['redirection'] );
		$body = $args['body'];
		same( $client, $body['client_id'] );
		same( 'client_credentials', $body['grant_type'] );
		same( 'https://graph.microsoft.com/.default', $body['scope'] );
		same( Client_Credential::ASSERTION_TYPE, $body['client_assertion_type'] );
		ok( ! isset( $body['client_secret'] ) );
		ok( ! str_contains( serialize( $args ), '-----BEGIN' ) );
		[ $head, $claims, $signature ] = explode( '.', $body['client_assertion'] );
		$header = json_decode( Jwt::b64url_decode( $head ), true );
		$data = json_decode( Jwt::b64url_decode( $claims ), true );
		same( 'PS256', $header['alg'] );
		same( Client_Credential::b64url( openssl_x509_fingerprint( $cert, 'sha256', true ) ), $header['x5t#S256'] );
		same( $client, $data['iss'] );
		same( $client, $data['sub'] );
		same( $url, $data['aud'] );
		ok( $data['exp'] > time() && $data['nbf'] <= time() && '' !== $signature );
		$ids[] = $data['jti'];
	}
	same( 2, count( array_unique( $ids ) ) );
	ok( $options === $GLOBALS['options'], 'no credential is persisted' );
	ok( ! str_contains( serialize( $identity ), '-----BEGIN' ) );
} );

test( 'missing, mismatched, expired, undersized and malformed material fails locally', static function () use ( $identity ) {
	[ $cert, $key ] = reader_pair();
	[ , $other ] = reader_pair();
	$calls = 0;
	$GLOBALS['http'] = static function () use ( &$calls ) { ++$calls; return http( 400 ); };
	foreach ( [
		[ '', $key ], [ $cert, '' ], [ $cert, $other ], [ $cert . $cert, $key ],
		[ 'file:///not-a-certificate', $key ], [ $cert, 'file:///not-a-key' ],
		reader_pair( 1024 ), reader_pair( 2048, 0 ),
	] as [ $candidate, $private ] ) {
		reader_pem( $candidate, $private );
		same( 0, Report_Identity::summary()['enabled'] );
		reader_rejected( $identity );
	}
	same( 0, $calls );
} );

test( 'a rejected assertion never retries with a different credential or algorithm', static function () use ( $identity ) {
	reader_pem( ...reader_pair() );
	$calls = 0;
	$GLOBALS['http'] = static function () use ( &$calls ) {
		++$calls;
		return http( 401, [ 'error_description' => 'AADSTS700027 signature synthetic-detail' ] );
	};
	reader_rejected( $identity );
	same( 1, $calls );
} );
