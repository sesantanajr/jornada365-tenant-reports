<?php
namespace J365TP\Reports;

use J365TP\Graph_Exception;
use J365TP\Row_Store;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * MFA / authentication methods registration (reports/authenticationMethods/userRegistrationDetails).
 * Requires AuditLog.Read.All; disabled users are not returned by Graph.
 */
final class Mfa extends Report_Base {

	/**
	 * Why Microsoft did not deliver the report: a tenant without Microsoft Entra ID P1/P2 and an account whose
	 * Entra roles do not read it are different refusals, and neither text repeats what the service wrote.
	 */
	private const NEEDS_LICENSE = 'O relatório de registro de métodos de autenticação requer Microsoft Entra ID P1 ou P2, e a Microsoft informou que este tenant não tem essa licença.';
	private const NEEDS_ROLE    = 'A Microsoft recusou a leitura do relatório de registro de métodos de autenticação. O portal usa a permissão AuditLog.Read.All; no acesso delegado, a conta conectada precisa de uma destas funções do Microsoft Entra: Reports Reader, Security Reader, Security Administrator ou Global Reader.';

	/** What is counted for all the accounts and again for each type of account. */
	private const TOTALS = [
		'total' => 0, 'mfaRegistered' => 0, 'mfaNotRegistered' => 0, 'mfaCapable' => 0, 'passwordless' => 0, 'phishingResistant' => 0, 'weakOnly' => 0,
		'adminsNoMfa' => 0, 'admins' => 0, 'ssprRegistered' => 0, 'strength' => [ 'none' => 0, 'weak' => 0, 'standard' => 0, 'strong' => 0 ], 'byMethod' => [], 'byDefault' => [],
	];

	public function initial_state( array $params ): array {
		return [ '_warnings' => [], 'reg' => new Row_Store() ];
	}

	public function step( array $state, array $params, float $deadline ): array {
		$url = '/v1.0/reports/authenticationMethods/userRegistrationDetails?$top=999';
		try {
			$done = $this->fetch_collection( $state, 'reg', $url, $deadline, [], [ $this, 'map_row' ] );
		} catch ( Graph_Exception $e ) {
			// The status and the code of Microsoft stay with the failure: the screen and the audit classify it by them.
			$kind = $e->report_issue()['kind'];
			if ( 'license' === $kind || 'access' === $kind ) {
				throw new Graph_Exception( 'license' === $kind ? self::NEEDS_LICENSE : self::NEEDS_ROLE, $e->getCode(), $e->graph_code() );
			}
			throw $e;
		}
		$n = count( $state['reg'] );
		return [ 'state' => $state, 'progress' => $n, 'total' => $done ? $n : 0, 'done' => $done, 'message' => sprintf( '%d usuários processados…', $n ) ];
	}

	public function map_row( array $r ): array {
		return [
			'id'                 => (string) $r['id'],
			'upn'                => (string) ( $r['userPrincipalName'] ?? '' ),
			'displayName'        => (string) ( $r['userDisplayName'] ?? '' ),
			'userType'           => ucfirst( strtolower( (string) ( $r['userType'] ?? '' ) ) ), // v1.0 returns member/guest
			'isAdmin'            => (bool) ( $r['isAdmin'] ?? false ),
			'mfaRegistered'      => (bool) ( $r['isMfaRegistered'] ?? false ),
			'mfaCapable'         => (bool) ( $r['isMfaCapable'] ?? false ),
			'passwordless'       => (bool) ( $r['isPasswordlessCapable'] ?? false ),
			'ssprRegistered'     => (bool) ( $r['isSsprRegistered'] ?? false ),
			'ssprEnabled'        => (bool) ( $r['isSsprEnabled'] ?? false ),
			'ssprCapable'        => (bool) ( $r['isSsprCapable'] ?? false ),
			'systemPreferred'    => (bool) ( $r['isSystemPreferredAuthenticationMethodEnabled'] ?? false ),
			'methods'            => array_values( (array) ( $r['methodsRegistered'] ?? [] ) ),
			// v1.0 has no defaultMfaMethod: the effective default is the system-preferred method when
			// that feature is on, otherwise the user's own preferred second factor.
			'defaultMethod'      => self::effective_default( $r ),
			'preferredSecondary' => (string) ( $r['userPreferredMethodForSecondaryAuthentication'] ?? '' ),
			'systemMethods'      => array_values( (array) ( $r['systemPreferredAuthenticationMethods'] ?? [] ) ),
			'lastUpdated'        => (string) ( $r['lastUpdatedDateTime'] ?? '' ),
		];
	}

	/** Names some tenants still receive in the system-preferred method → the documented ones. */
	private const SAME_METHOD = [
		'phoneappnotification' => 'push', 'phoneappotp' => 'oath', 'sms' => 'sms', 'onewaysms' => 'sms', 'twowayvoicemobile' => 'voiceMobile',
		'twowayvoicealternatemobile' => 'voiceAlternateMobile', 'twowayvoiceoffice' => 'voiceOffice', 'fido2' => 'fido2', 'windowshelloforbusiness' => 'windowsHelloForBusiness',
	];

	private static function effective_default( array $r ): string {
		$system = array_values( array_filter( (array) ( $r['systemPreferredAuthenticationMethods'] ?? [] ), fn( $m ) => $m && 'none' !== $m ) );
		if ( ! empty( $r['isSystemPreferredAuthenticationMethodEnabled'] ) && $system ) {
			return self::SAME_METHOD[ strtolower( (string) $system[0] ) ] ?? (string) $system[0];
		}
		$user = (string) ( $r['userPreferredMethodForSecondaryAuthentication'] ?? '' );
		return 'none' === $user ? '' : $user;
	}

	/** The totals an account belongs to. Microsoft sends member or guest; a type the portal does not know stays apart. */
	private static function type_of( array $r ): string {
		return [ 'Member' => 'member', 'Guest' => 'guest' ][ $r['userType'] ] ?? 'other';
	}

	public function finalize( array $state, array $params ): array {
		$rows    = new Row_Store();
		// Phishing-resistant = methods accepted by the built-in "Phishing-resistant MFA" authentication
		// strength (FIDO2/passkeys, Windows Hello for Business, Platform SSO secure enclave key).
		// Authenticator phone sign-in and TAP are passwordless/strong but not phishing-resistant.
		$strong  = [ 'fido2SecurityKey', 'windowsHelloForBusiness', 'passKeyDeviceBound', 'passKeyDeviceBoundAuthenticator', 'passKeyDeviceBoundWindowsHello', 'passKeySynced', 'macOsSecureEnclaveKey' ];
		$weak    = [ 'mobilePhone', 'alternateMobilePhone', 'officePhone', 'email', 'securityQuestion' ];
		// A guest can satisfy MFA in the organization it comes from, when this tenant trusts it, and then registers
		// nothing here. Counted together with the members, guests hide how many of the organization's own people
		// have no MFA: 500 members at 100% and 400 guests at 10% would read as 60%. The same numbers are kept
		// for all the accounts and for each type.
		$summary = self::TOTALS;
		$by_type = [ 'member' => self::TOTALS, 'guest' => self::TOTALS, 'other' => self::TOTALS ];
		foreach ( $state['reg'] as $r ) {
			$has_strong = (bool) array_intersect( $r['methods'], $strong );
			// One definition for the whole report: the account is registered for MFA and every method it has is
			// easy to intercept. An account with only an e-mail for password reset has no MFA at all.
			$only_weak  = $r['mfaRegistered'] && $r['methods'] && ! array_diff( $r['methods'], array_merge( $weak, [ 'none' ] ) );
			$r['phishingResistant'] = $has_strong;
			$r['weakOnly']          = $only_weak;
			$r['strength']          = ! $r['mfaRegistered'] ? 'none' : ( $has_strong ? 'strong' : ( $only_weak ? 'weak' : 'standard' ) );
			$r['risk']              = $r['isAdmin'] && ! $r['mfaRegistered'] ? 'Crítico' : ( ! $r['mfaRegistered'] ? 'Alto' : ( $only_weak ? 'Médio' : 'Baixo' ) );
			$rows->add( $r );
			self::count_account( $summary, $r );
			self::count_account( $by_type[ self::type_of( $r ) ], $r );
		}
		$summary           = self::ranked( $summary );
		$summary['byType'] = array_map( [ self::class, 'ranked' ], $by_type );

		return [
			'rows'    => $rows,
			'summary' => $summary,
			'_meta'   => [ 'rows' => count( $rows ) ],
		];
	}

	/** The methods of a group of accounts, the most used first. */
	private static function ranked( array $totals ): array {
		arsort( $totals['byMethod'] );
		arsort( $totals['byDefault'] );
		return $totals;
	}

	private static function count_account( array &$totals, array $r ): void {
		$totals['total']++;
		$totals[ $r['mfaRegistered'] ? 'mfaRegistered' : 'mfaNotRegistered' ]++;
		$totals['mfaCapable']        += $r['mfaCapable'] ? 1 : 0;
		$totals['passwordless']      += $r['passwordless'] ? 1 : 0;
		$totals['phishingResistant'] += $r['phishingResistant'] ? 1 : 0;
		$totals['weakOnly']          += $r['weakOnly'] ? 1 : 0;
		$totals['ssprRegistered']    += $r['ssprRegistered'] ? 1 : 0;
		$totals['strength'][ $r['strength'] ]++;
		if ( $r['isAdmin'] ) {
			$totals['admins']++;
			$totals['adminsNoMfa'] += $r['mfaRegistered'] ? 0 : 1;
		}
		foreach ( $r['methods'] as $m ) {
			$totals['byMethod'][ $m ] = ( $totals['byMethod'][ $m ] ?? 0 ) + 1;
		}
		$d                         = $r['defaultMethod'] ?: 'none';
		$totals['byDefault'][ $d ] = ( $totals['byDefault'][ $d ] ?? 0 ) + 1;
	}
}
