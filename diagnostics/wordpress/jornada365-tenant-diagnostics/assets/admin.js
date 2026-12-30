/* Copy buttons and confirmations of the page "Falhas e evidências". */
document.addEventListener( 'click', async ( event ) => {
	const button = event.target.closest( '.j365td button' );
	if ( ! button ) {
		return;
	}
	if ( button.dataset.confirm && ! window.confirm( button.dataset.confirm ) ) {
		event.preventDefault();
		return;
	}
	if ( 'copy' in button.dataset ) {
		const field = button.parentElement.querySelector( 'input' );
		field.select();
		try {
			await navigator.clipboard.writeText( field.value );
		} catch {
			document.execCommand( 'copy' ); // pages without HTTPS
		}
		button.textContent = 'Copiado';
		setTimeout( () => { button.textContent = 'Copiar'; }, 2000 );
	}
} );
