import useOnyx from '@hooks/useOnyx';

import {beginAppleSignIn} from '@libs/actions/Session';
import {getDevicePreferredLocale} from '@libs/Localize';
import Log from '@libs/Log';

import CONFIG from '@src/CONFIG';
import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type Locale from '@src/types/onyx/Locale';
import type {StoredMarketingAttribution} from '@src/types/onyx/MarketingAttribution';
import type {AppleIDSignInOnFailureEvent, AppleIDSignInOnSuccessEvent} from '@src/types/web/dom';

import type {NativeConfig} from 'react-native-config';
import type {OnyxEntry} from 'react-native-onyx';

import {useIsFocused} from '@react-navigation/native';
import React, {useEffect, useState} from 'react';
import Config from 'react-native-config';

import type AppleSignInProps from './types';

import MAP_EXFY_LOCALE_TO_APPLE_LOCALE from './AppleSignInLocales';

// react-native-config doesn't trim whitespace on iOS for some reason so we
// add a trim() call to lodashGet here to prevent headaches.
const getConfig = (config: NativeConfig, key: string, defaultValue: string) => (config?.[key] ?? defaultValue).trim();

type AppleSignInDivProps = {
    isDesktopFlow: boolean;
    onPointerDown?: () => void;
    onSDKUnavailable: () => void;
};

type SingletonAppleSignInButtonProps = AppleSignInDivProps;

/**
 * Apple Sign In Configuration for Web.
 */
const config = {
    clientId: getConfig(Config, 'ASI_CLIENTID_OVERRIDE', CONFIG.APPLE_SIGN_IN.SERVICE_ID),
    scope: 'name email',
    // never used, but required for configuration
    redirectURI: getConfig(Config, 'ASI_REDIRECTURI_OVERRIDE', CONFIG.APPLE_SIGN_IN.REDIRECT_URI),
    state: '',
    nonce: '',
    usePopup: true,
};

/**
 * Apple Sign In success and failure listeners.
 */

const successListener = (event: AppleIDSignInOnSuccessEvent, preferredLocale?: Locale, marketingAttribution?: OnyxEntry<StoredMarketingAttribution>) => {
    const token = event.detail.authorization.id_token;
    beginAppleSignIn(token, preferredLocale, marketingAttribution);
};

const failureListener = (event: AppleIDSignInOnFailureEvent) => {
    if (!event.detail || event.detail.error === 'popup_closed_by_user') {
        return null;
    }
    Log.warn(`Apple sign-in failed: ${event.detail.error}`);
};

function getAppleAuthScriptSrc(): string {
    const localeCode = MAP_EXFY_LOCALE_TO_APPLE_LOCALE[getDevicePreferredLocale()];
    return `https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1//${localeCode}/appleid.auth.js`;
}

function getAppleAuth() {
    const auth = window.AppleID?.auth;
    if (typeof auth?.init !== 'function') {
        return undefined;
    }
    const init = auth.init;
    return {
        init: (clientConfig: typeof config) => init.call(auth, clientConfig),
    };
}

/**
 * Apple Sign In button for Web.
 */
function AppleSignInDiv({isDesktopFlow, onPointerDown, onSDKUnavailable}: AppleSignInDivProps) {
    const [preferredLocale] = useOnyx(ONYXKEYS.NVP_PREFERRED_LOCALE);
    const [marketingAttribution] = useOnyx(ONYXKEYS.MARKETING_ATTRIBUTION);
    useEffect(() => {
        // `init` renders the button, so it must be called after the div is
        // first mounted.
        const appleAuth = getAppleAuth();
        if (!appleAuth) {
            Log.warn('[AppleSignIn] Apple sign-in SDK unavailable during initialization');
            onSDKUnavailable();
            return;
        }
        try {
            appleAuth.init(config);
        } catch (error: unknown) {
            Log.warn('[AppleSignIn] Failed to initialize Apple sign-in SDK', {
                error: error instanceof Error ? error.message : String(error),
            });
            onSDKUnavailable();
        }
    }, [onSDKUnavailable]);
    //  Result listeners need to live within the focused item to avoid duplicate
    //  side effects on success and failure.
    //  The success listener is kept in a variable so the cleanup removes the same function, otherwise a re-run of this effect would
    //  leave the previous listener attached and sign in twice.
    React.useEffect(() => {
        const onSuccess = (event: AppleIDSignInOnSuccessEvent) => successListener(event, preferredLocale, marketingAttribution);
        document.addEventListener('AppleIDSignInOnSuccess', onSuccess);
        document.addEventListener('AppleIDSignInOnFailure', failureListener);
        return () => {
            document.removeEventListener('AppleIDSignInOnSuccess', onSuccess);
            document.removeEventListener('AppleIDSignInOnFailure', failureListener);
        };
    }, [preferredLocale, marketingAttribution]);

    return isDesktopFlow ? (
        <div
            id="appleid-signin"
            data-mode="center-align"
            data-type="continue"
            data-color="white"
            data-border="false"
            data-border-radius="50"
            data-width={CONST.SIGN_IN_FORM_WIDTH}
            data-height="52"
            style={{cursor: 'pointer'}}
            onPointerDown={onPointerDown}
        />
    ) : (
        <div
            id="appleid-signin"
            data-mode="logo-only"
            data-type="sign in"
            data-color="white"
            data-border="false"
            data-border-radius="50"
            data-size="40"
            style={{cursor: 'pointer'}}
            onPointerDown={onPointerDown}
        />
    );
}

// The Sign in with Apple script may fail to render button if there are multiple
// of these divs present in the app, as it matches based on div id. So we'll
// only mount the div when it should be visible.
function SingletonAppleSignInButton({isDesktopFlow, onPointerDown, onSDKUnavailable}: SingletonAppleSignInButtonProps) {
    const isFocused = useIsFocused();
    if (!isFocused) {
        return null;
    }
    return (
        <AppleSignInDiv
            isDesktopFlow={isDesktopFlow}
            onPointerDown={onPointerDown}
            onSDKUnavailable={onSDKUnavailable}
        />
    );
}

function AppleSignIn({isDesktopFlow = false, onPointerDown}: AppleSignInProps) {
    const [isSDKReady, setIsSDKReady] = useState(() => !!getAppleAuth());
    const handleSDKUnavailable = () => setIsSDKReady(false);

    useEffect(() => {
        if (getAppleAuth()) {
            return;
        }

        const scriptSrc = getAppleAuthScriptSrc();
        const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${scriptSrc}"]`);
        const script = existingScript ?? document.createElement('script');

        let removeListeners = () => {};

        const failToLoad = (reason: string) => {
            removeListeners();
            if (script.isConnected) {
                script.remove();
                Log.warn(reason);
            }
        };

        const handleLoad = () => {
            removeListeners();
            if (!getAppleAuth()) {
                failToLoad('[AppleSignIn] Apple sign-in script loaded without window.AppleID.auth.init');
                return;
            }
            setIsSDKReady(true);
        };

        const handleError = () => {
            failToLoad('[AppleSignIn] Failed to load Apple sign-in script');
        };

        removeListeners = () => {
            script.removeEventListener('load', handleLoad);
            script.removeEventListener('error', handleError);
        };

        script.addEventListener('load', handleLoad);
        script.addEventListener('error', handleError);

        if (!existingScript) {
            script.src = scriptSrc;
            script.async = true;
            document.body.appendChild(script);
        }

        return removeListeners;
    }, []);

    if (!isSDKReady) {
        return null;
    }

    return (
        <SingletonAppleSignInButton
            isDesktopFlow={isDesktopFlow}
            onPointerDown={onPointerDown}
            onSDKUnavailable={handleSDKUnavailable}
        />
    );
}

export default AppleSignIn;
