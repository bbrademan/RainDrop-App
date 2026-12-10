/* global $, qrcode */

/* ViriDrop App: remote access (ViriDrop Cloud)
 * Based on the OpenSprinkler App, Copyright (C) 2015 - present, Samer Albahra.
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

// Configure module
var OSApp = OSApp || {};
OSApp.RemoteAccess = OSApp.RemoteAccess || {};

// The hosted app that a phone uses away from home.
OSApp.RemoteAccess.APP_URL = "https://ui.viridrop.com/";

// Key carried by an "add this controller" link, captured once at start-up.
OSApp.RemoteAccess.pendingAdd = undefined;

OSApp.RemoteAccess.isValidKey = function( key ) {
	return typeof key === "string" && /^OT[0-9a-f]{30}$/i.test( key );
};

// Link that opens the hosted app and offers to add this controller by its key.
OSApp.RemoteAccess.addLink = function( key, name ) {
	return OSApp.RemoteAccess.APP_URL + "?add=" + encodeURIComponent( key ) +
		( name ? "&name=" + encodeURIComponent( name ) : "" );
};

// Reads ?add=<key>&name=<name> once, then removes it from the address bar so the key
// does not linger in history or bookmarks. Returns {key, name} or null.
OSApp.RemoteAccess.takePendingAdd = function() {
	if ( OSApp.RemoteAccess.pendingAdd !== undefined ) {
		var taken = OSApp.RemoteAccess.pendingAdd;
		OSApp.RemoteAccess.pendingAdd = null;
		return taken;
	}
	OSApp.RemoteAccess.pendingAdd = null;
	if ( OSApp.currentSession.local || typeof URLSearchParams === "undefined" ) {
		return null;
	}
	var params = new URLSearchParams( window.location.search ),
		key = params.get( "add" );
	if ( !key ) {
		return null;
	}
	try {
		params.delete( "add" );
		params.delete( "name" );
		var rest = params.toString();
		window.history.replaceState( null, "", window.location.pathname + ( rest ? "?" + rest : "" ) + window.location.hash );
	} catch ( e ) { /* address bar unchanged */ }
	if ( !OSApp.RemoteAccess.isValidKey( key ) ) {
		return null;
	}
	return { key: key, name: ( params.get( "name" ) || "" ).slice( 0, 50 ) };
};

// Called while the app chooses which controller to open. Returns true when it has taken over
// (switching to a controller already saved with this key).
OSApp.RemoteAccess.handlePendingAdd = function( sites, current ) {
	var pending = OSApp.RemoteAccess.takePendingAdd();
	if ( !pending ) {
		return false;
	}
	var existing = Object.keys( sites ).filter( function( name ) {
		return sites[ name ].os_token === pending.key;
	} )[ 0 ];
	if ( existing ) {
		if ( existing !== current ) {
			OSApp.Storage.set( { "current_site": existing }, function() {
				OSApp.Sites.checkConfigured();
			} );
			return true;
		}
		return false;
	}
	// Open the form once the page the app is about to show has appeared (a popup opened during a
	// page change is closed by it); fall back to a timer if no page change comes.
	var opened = false,
		open = function() {
			if ( opened ) {
				return;
			}
			opened = true;
			OSApp.RemoteAccess.openAddForm( pending );
		};
	$( document ).one( "pagecontainershow", function() {
		setTimeout( open, 300 );
	} );
	setTimeout( open, 3000 );
	// A new key: go straight to the add form. Don't first open the saved controller, which may
	// be unreachable (e.g. it was saved with this controller's old key) and would show an error.
	if ( Object.keys( sites ).length ) {
		OSApp.UIDom.changePage( "#site-control", { transition: "none" } );
		return true;
	}
	return false;
};

// The usual "New ViriDrop Device" form with the key filled in (and hidden): only the password is asked.
OSApp.RemoteAccess.openAddForm = function( pending ) {
	if ( $.mobile.popup && $.mobile.popup.active ) {
		$.mobile.popup.active.element.one( "popupafterclose", function() {
			OSApp.RemoteAccess.openAddForm( pending );
		} );
		return;
	}
	OSApp.Sites.showAddNew( pending.key );
	$( "#os_name" ).val( pending.name || "My ViriDrop" );
	$( "#os_pw" ).trigger( "focus" );
};

OSApp.RemoteAccess.qrSvg = function( text ) {
	if ( typeof qrcode !== "function" ) {
		return "";
	}
	try {
		var code = qrcode( 0, "M" );
		code.addData( text );
		code.make();
		return code.createSvgTag( { cellSize: 5, margin: 3, scalable: true } );
	} catch ( e ) {
		return "";
	}
};

// Side menu > Remote Access.
OSApp.RemoteAccess.show = function() {
	var settings = OSApp.currentSession.controller.settings || {},
		otc = settings.otc || {},
		blocked = Number( settings.otcb ) || 0,
		status = Number( settings.otcs ) || 0,
		name = ( settings.dname || "" ).trim(),
		body = "";

	if ( blocked === 1 ) {
		body = "<p>" + OSApp.Language._( "Remote access is off until you replace the factory device password with your own." ) + "</p>" +
			"<button class='ra-password ui-btn ui-btn-b ui-corner-all'>" + OSApp.Language._( "Change Password" ) + "</button>";
	} else if ( blocked === 2 ) {
		body = "<p>" + OSApp.Language._( "Remote access is off while Ignore Password is turned on. Turn it off in Edit Options." ) + "</p>";
	} else if ( !otc.en || !OSApp.RemoteAccess.isValidKey( otc.token ) ) {
		body = "<p>" + OSApp.Language._( "Remote access is not set up on this controller." ) + "</p>" +
			"<p class='smaller'>" + OSApp.Language._( "Turn it on in Edit Options, Integrations, OTC, with the key from ViriDrop." ) + "</p>";
	} else {
		var link = OSApp.RemoteAccess.addLink( otc.token, name ),
			svg = OSApp.RemoteAccess.qrSvg( link );
		body = "<p><b>" + OSApp.Language._( "Status" ) + ":</b> " + OSApp.SystemDiagnostics.resolveOTCStatus( status, blocked ) + "</p>" +
			"<p>" + OSApp.Language._( "Scan this code with a phone to add this controller. It works at home and away. The device password is still needed." ) + "</p>" +
			( svg ? "<div class='ra-qr' style='width:220px;max-width:100%;margin:0 auto;background:#fff'>" + svg + "</div>" : "" ) +
			"<a class='ra-open ui-btn ui-btn-b ui-corner-all' target='_blank' rel='noopener noreferrer'>" +
				OSApp.Language._( "Open on This Device" ) + "</a>" +
			"<p class='smaller'>" + OSApp.Language._( "Opens the ViriDrop app with remote access. Tip: add it to your home screen." ) + "</p>" +
			"<button class='ra-share ui-btn ui-corner-all'>" + OSApp.Language._( "Share Access" ) + "</button>" +
			"<p class='smaller'>" + OSApp.Language._( "Sends this link by text or email. Share it only with people you trust; they also need the device password." ) + "</p>" +
			( Number( settings.otcp ) === 1 ?
				( OSApp.currentSession.token ?
					"<p class='smaller'>" + OSApp.Language._( "To replace this key, open the app on your home network." ) + "</p>" :
					"<button class='ra-reset ui-btn ui-corner-all'>" + OSApp.Language._( "Reset Remote Access Key" ) + "</button>" ) : "" );
	}

	var popup = $( "<div data-role='popup' id='remoteAccess' class='ui-content ui-page-theme-a' style='max-width:340px'>" +
		"<h3 class='center' style='margin-top:0'>" + OSApp.Language._( "Remote Access" ) + "</h3>" + body + "</div>" );

	popup.find( ".ra-open" ).attr( "href", link );
	popup.find( ".ra-share" ).on( "click", function() {
		OSApp.RemoteAccess.share( link, name );
		return false;
	} );
	popup.find( ".ra-reset" ).on( "click", function() {
		popup.one( "popupafterclose", OSApp.RemoteAccess.resetKey ).popup( "close" );
		return false;
	} );
	popup.find( ".ra-password" ).on( "click", function() {
		popup.one( "popupafterclose", function() {
			OSApp.Network.changePassword();
		} ).popup( "close" );
		return false;
	} );

	OSApp.UIDom.openPopup( popup );
	return false;
};

// Share the add link through the phone's share sheet, or copy it where that isn't available.
OSApp.RemoteAccess.share = function( link, name ) {
	var text = OSApp.Language._( "Add my ViriDrop to your phone. You will also need the device password." );
	if ( navigator.share ) {
		navigator.share( { title: name || "ViriDrop", text: text, url: link } ).catch( function() {} );
		return;
	}
	var copied = function() {
			OSApp.Errors.showError( OSApp.Language._( "Link copied. Paste it into a text or email." ) );
		},
		// Plain-http pages (the controller's own address) have no navigator.clipboard;
		// the older copy command still works there.
		legacyCopy = function() {
			var area = document.createElement( "textarea" ), ok = false;
			area.value = link;
			area.setAttribute( "readonly", "" );
			area.style.position = "fixed";
			area.style.opacity = "0";
			document.body.appendChild( area );
			area.select();
			try { ok = document.execCommand( "copy" ); } catch ( e ) { ok = false; }
			document.body.removeChild( area );
			if ( ok ) {
				copied();
			} else {
				OSApp.Errors.showError( link );
			}
		};
	if ( navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext ) {
		navigator.clipboard.writeText( link ).then( copied, legacyCopy );
		return;
	}
	legacyCopy();
};

// Replace this controller's remote-access key (home network only). The controller asks the key
// service with its device secret, saves the new key and restarts.
OSApp.RemoteAccess.resetKey = function() {
	OSApp.UIDom.areYouSure( OSApp.Language._( "Replace the remote access key?" ),
		OSApp.Language._( "The QR label, shared links and phones using the old key stop working. Each phone then needs the new code from this page. ViriDrop restarts." ),
		function() {
			$.mobile.loading( "show" );
			OSApp.Firmware.sendToOS( "/rk?pw=", "json" ).done( function( result ) {
				$.mobile.loading( "hide" );
				if ( result && result.result === 1 && OSApp.RemoteAccess.isValidKey( result.key ) ) {
					var otc = OSApp.currentSession.controller.settings.otc || {};
					otc.token = result.key;
					OSApp.currentSession.controller.settings.otc = otc;
					OSApp.Errors.showError( OSApp.Language._( "New key set. ViriDrop is restarting; open Remote Access again in a minute for the new code." ) );
				} else {
					OSApp.Errors.showError( OSApp.Language._( "The key could not be replaced. Check the internet connection and try again." ) );
				}
			} ).fail( function() {
				$.mobile.loading( "hide" );
				OSApp.Errors.showError( OSApp.Language._( "The key could not be replaced. Check the internet connection and try again." ) );
			} );
		} );
};

// Required first step: while the factory password is set, ask for a new one every time the app
// loads. The reminder itself cannot be dismissed; closing the password form brings it back.
OSApp.RemoteAccess.promptPasswordChange = function() {
	if ( OSApp.RemoteAccess.passwordPromptOpen ) {
		return;
	}
	if ( $.mobile.popup && $.mobile.popup.active ) {
		setTimeout( OSApp.RemoteAccess.promptPasswordChange, 1500 );
		return;
	}
	OSApp.RemoteAccess.passwordPromptOpen = true;

	var popup = $( "<div data-role='popup' id='setPasswordFirst' class='ui-content ui-page-theme-a' data-dismissible='false' style='max-width:340px'>" +
		"<h3 class='center' style='margin-top:0'>" + OSApp.Language._( "Set Your Device Password" ) + "</h3>" +
		"<p>" + OSApp.Language._( "This ViriDrop still has its factory password. Anyone who knows it could run your sprinklers." ) + "</p>" +
		"<p>" + OSApp.Language._( "Choose your own password to continue. Remote access turns on after you do." ) + "</p>" +
		"<button class='ra-set ui-btn ui-btn-b ui-corner-all'>" + OSApp.Language._( "Set Password" ) + "</button>" +
	"</div>" );

	popup.find( ".ra-set" ).on( "click", function() {
		popup.one( "popupafterclose", function() {
			OSApp.Network.changePassword( {
				// If the form is closed without a new password, ask again.
				afterClose: function() {
					OSApp.RemoteAccess.passwordPromptOpen = false;
					setTimeout( function() {
						if ( OSApp.RemoteAccess.needsPasswordChange() ) {
							OSApp.RemoteAccess.promptPasswordChange();
						}
					}, 300 );
				}
			} );
		} ).popup( "close" );
		return false;
	} );

	OSApp.UIDom.openPopup( popup, { dismissible: false } );
};

OSApp.RemoteAccess.needsPasswordChange = function() {
	var options = OSApp.currentSession.controller && OSApp.currentSession.controller.options;
	if ( !options || Number( options.hwv ) === 255 || Number( options.ipas ) === 1 ) {
		return false;
	}
	var password = typeof OSApp.currentSession.pass === "string" ? OSApp.currentSession.pass.toLowerCase() : "";
	return password === "opendoor" || password === "a6d82bced638de3def1e9bbb4983225c";
};
