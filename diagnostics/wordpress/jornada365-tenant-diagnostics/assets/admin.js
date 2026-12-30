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
		let copied = true;
		try {
			await navigator.clipboard.writeText( field.value );
		} catch {
			copied = document.execCommand( 'copy' ); // pages without HTTPS
		}
		button.textContent = copied ? 'Copiado' : 'Use Ctrl+C'; // the text is selected: the keyboard still copies it
		setTimeout( () => { button.textContent = 'Copiar'; }, 2000 );
	}
} );
