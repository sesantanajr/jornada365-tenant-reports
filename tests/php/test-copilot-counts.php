<?php
/** CSV and JSON can return a blank, a malformed count, or the integer zero. */
require __DIR__ . '/lib.php';

use J365TP\Reports\Copilot;

test( 'Copilot separates zero, missing and malformed counts without exposing rejected cell contents', function () {
	$csv = csv(
		[ 'Report Refresh Date', 'Report Period', 'Any App Enabled Users', 'Any App Active Users',
			'Word Enabled Users', 'Word Active Users', 'Excel Enabled Users', 'Excel Active Users',
			'Outlook Enabled Users', 'Outlook Active Users', 'Edge Enabled Users', 'Edge Active Users' ],
		[ [ '2026-10-01', 28, '000', '0', '', '', ' 0009 ', '0', '8', '-1', 'SECRETCELL', '3' ] ]
	);
	graph( [ '/copilot/reports/' => http( 200, $csv ) ] );
	$data = report( Copilot::class );
	$apps = by( $data['rows'], 'app' );
	same( [ 'enabled' => 0, 'active' => 0, 'inactive' => 0, 'rate' => null ], $data['summary'] );
	same( [ null, null, false ], [ $apps['Word']['enabled'], $apps['Word']['active'], isset( $apps['Word']['invalid'] ) ] );
	same( [ 9, 0, 0 ], [ $apps['Excel']['enabled'], $apps['Excel']['active'], $apps['Excel']['rate'] ] );
	same( [ true, null, null ], [ $apps['Outlook']['invalid'], $apps['Outlook']['active'], $apps['Outlook']['rate'] ] );
	same( [ true, null, null ], [ $apps['Edge']['invalid'], $apps['Edge']['enabled'], $apps['Edge']['inactive'] ] );
	ok( ! str_contains( json_encode( $data ), 'SECRETCELL' ) );
} );

test( 'Copilot never treats oversized integers or non-integer JSON counts as valid', function () {
	graph( [ '/copilot/reports/' => [ 'value' => [ [ 'reportRefreshDate' => '2026-10-01', 'adoptionByProduct' => [
		[ 'reportPeriod' => 28, 'anyAppEnabledUsers' => str_repeat( '9', 50 ), 'anyAppActiveUsers' => 0, 'wordEnabledUsers' => 12, 'wordActiveUsers' => 2.5 ],
	] ] ] ] ] );
	$data = report( Copilot::class );
	same( [ true, null, null ], [ $data['summary']['invalid'], $data['summary']['enabled'], $data['summary']['rate'] ] );
	same( [ true, null, null ], [ $data['rows'][0]['invalid'], $data['rows'][0]['active'], $data['rows'][0]['rate'] ] );
} );
