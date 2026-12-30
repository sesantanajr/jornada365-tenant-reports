<?php
/** Runs before WordPress: the address of the site is the one the test opened. */
define( 'WP_HOME', getenv( 'J365_E2E_URL' ) );
define( 'WP_SITEURL', WP_HOME );
