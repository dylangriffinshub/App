import {act, render, screen} from '@testing-library/react-native';

import type * as WebAppleSignInModule from '@components/SignInButtons/AppleSignIn/index';
import Text from '@components/Text';

import {beginAppleSignIn} from '@libs/actions/Session';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';

import type {useSyncExternalStore} from 'react';

import React from 'react';
import {ErrorBoundary} from 'react-error-boundary';
import {View} from 'react-native';
import Onyx from 'react-native-onyx';

const mockLogWarn = jest.fn();
let mockIsFocused = true;
const mockIsFocusedListeners = new Set<() => void>();

function setMockIsFocused(nextValue: boolean) {
    act(() => {
        mockIsFocused = nextValue;
        for (const listener of mockIsFocusedListeners) {
            listener();
        }
    });
}

jest.mock('@react-navigation/native', () => {
    const {useSyncExternalStore: useStore} = jest.requireActual<{useSyncExternalStore: typeof useSyncExternalStore}>('react');
    const subscribe = (listener: () => void) => {
        mockIsFocusedListeners.add(listener);
        return () => mockIsFocusedListeners.delete(listener);
    };
    return {
        useIsFocused: () => useStore(subscribe, () => mockIsFocused),
    };
});

jest.mock('@libs/actions/Session', () => ({
    beginAppleSignIn: jest.fn(),
}));

jest.mock('@libs/Localize', () => ({
    getDevicePreferredLocale: () => 'en',
}));

jest.mock('@components/Text', () => {
    const {Text: MockText} = jest.requireActual<{Text: typeof Text}>('react-native');
    return MockText;
});

jest.mock('@libs/Log', () => ({
    warn: (...args: unknown[]) => {
        mockLogWarn(...args);
    },
}));

const AppleSignIn = jest.requireActual<typeof WebAppleSignInModule>('@components/SignInButtons/AppleSignIn/index.tsx').default;

const APPLE_SCRIPT_SELECTOR = 'script[src*="appleid.auth.js"]';

function getAppleScripts(): HTMLScriptElement[] {
    return Array.from(document.querySelectorAll<HTMLScriptElement>(APPLE_SCRIPT_SELECTOR));
}

function dispatchScriptEvent(script: HTMLScriptElement, type: 'load' | 'error') {
    act(() => {
        script.dispatchEvent(new Event(type));
    });
}

function queryAppleDiv() {
    return screen.UNSAFE_queryByProps({id: 'appleid-signin'});
}

function renderWithBoundary(isDesktopFlow = false) {
    const onError = jest.fn();
    const renderResult = render(
        <ErrorBoundary
            fallbackRender={() => <Text>Root error page</Text>}
            onError={onError}
        >
            <View>
                <Text>Other sign-in options</Text>
                <AppleSignIn isDesktopFlow={isDesktopFlow} />
            </View>
        </ErrorBoundary>,
    );
    return {...renderResult, onError};
}

describe('AppleSignIn (web)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockIsFocused = true;
        delete window.AppleID;
        delete window.appleAuthScriptLoaded;
        for (const script of getAppleScripts()) {
            script.remove();
        }
        return Onyx.clear();
    });

    afterEach(() => {
        delete window.AppleID;
        delete window.appleAuthScriptLoaded;
        for (const script of getAppleScripts()) {
            script.remove();
        }
        jest.restoreAllMocks();
    });

    it.each([
        ['window.AppleID is undefined', () => undefined],
        ['window.AppleID.auth is missing', () => ({})],
        ['window.AppleID.auth.init is not a function', () => ({auth: {}})],
    ])('does not reach the root error boundary when the script loads and %s', (_label, getGlobal) => {
        jest.spyOn(console, 'error').mockImplementation(() => {});
        const {onError, unmount} = renderWithBoundary();
        const scripts = getAppleScripts();
        expect(scripts).toHaveLength(1);

        window.AppleID = getGlobal();
        dispatchScriptEvent(scripts[0], 'load');

        expect(onError).not.toHaveBeenCalled();
        expect(screen.queryByText('Root error page')).toBeNull();
        expect(screen.getByText('Other sign-in options')).toBeOnTheScreen();
        expect(queryAppleDiv()).toBeNull();
        expect(mockLogWarn).toHaveBeenCalledTimes(1);
        expect(getAppleScripts()).toHaveLength(0);

        // A later mount can retry cleanly because the dead script element was removed
        unmount();
        renderWithBoundary();
        expect(getAppleScripts()).toHaveLength(1);
    });

    it('logs a warning and removes the script when loading fails with an error event', () => {
        const {onError} = renderWithBoundary();
        const scripts = getAppleScripts();
        expect(scripts).toHaveLength(1);

        dispatchScriptEvent(scripts[0], 'error');

        expect(onError).not.toHaveBeenCalled();
        expect(screen.getByText('Other sign-in options')).toBeOnTheScreen();
        expect(queryAppleDiv()).toBeNull();
        expect(mockLogWarn).toHaveBeenCalledTimes(1);
        expect(getAppleScripts()).toHaveLength(0);
    });

    it('unmounts the button and listeners without crashing if the SDK vanishes before refocus', () => {
        const mockInit = jest.fn();
        const removeSpy = jest.spyOn(document, 'removeEventListener');
        window.AppleID = {auth: {init: mockInit}};
        const {onError} = renderWithBoundary();
        expect(mockInit).toHaveBeenCalledTimes(1);
        expect(queryAppleDiv()).not.toBeNull();

        setMockIsFocused(false);
        expect(queryAppleDiv()).toBeNull();

        delete window.AppleID;
        setMockIsFocused(true);

        expect(onError).not.toHaveBeenCalled();
        expect(screen.getByText('Other sign-in options')).toBeOnTheScreen();
        expect(queryAppleDiv()).toBeNull();
        expect(mockLogWarn).toHaveBeenCalledTimes(1);
        expect(removeSpy).toHaveBeenCalledWith('AppleIDSignInOnSuccess', expect.any(Function));
        expect(removeSpy).toHaveBeenCalledWith('AppleIDSignInOnFailure', expect.any(Function));
    });

    it('contains synchronous errors thrown by window.AppleID.auth.init and cleans up listeners', () => {
        const mockInit = jest.fn(() => {
            throw new Error('SDK init exploded');
        });
        const removeSpy = jest.spyOn(document, 'removeEventListener');
        window.AppleID = {auth: {init: mockInit}};

        const {onError} = renderWithBoundary();

        expect(onError).not.toHaveBeenCalled();
        expect(screen.getByText('Other sign-in options')).toBeOnTheScreen();
        expect(queryAppleDiv()).toBeNull();
        expect(mockInit).toHaveBeenCalledTimes(1);
        expect(mockLogWarn).toHaveBeenCalledWith('[AppleSignIn] Failed to initialize Apple sign-in SDK', {
            error: 'SDK init exploded',
        });
        expect(removeSpy).toHaveBeenCalledWith('AppleIDSignInOnSuccess', expect.any(Function));
        expect(removeSpy).toHaveBeenCalledWith('AppleIDSignInOnFailure', expect.any(Function));
    });

    it('initializes the button and forwards sign-in events with locale and marketing attribution when the SDK loads', async () => {
        await Onyx.merge(ONYXKEYS.NVP_PREFERRED_LOCALE, CONST.LOCALES.FR);
        await Onyx.merge(ONYXKEYS.MARKETING_ATTRIBUTION, {
            gclid: 'test-gclid',
            capturedAt: Date.now(),
        });
        const mockInit = jest.fn();
        const {onError} = renderWithBoundary(true);
        const scripts = getAppleScripts();
        expect(scripts).toHaveLength(1);

        window.AppleID = {auth: {init: mockInit}};
        dispatchScriptEvent(scripts[0], 'load');

        expect(onError).not.toHaveBeenCalled();
        expect(queryAppleDiv()).not.toBeNull();
        expect(mockInit).toHaveBeenCalledTimes(1);
        expect(mockLogWarn).not.toHaveBeenCalled();

        act(() => {
            document.dispatchEvent(
                new CustomEvent('AppleIDSignInOnSuccess', {
                    detail: {
                        authorization: {
                            // eslint-disable-next-line @typescript-eslint/naming-convention
                            id_token: 'apple-id-token',
                        },
                    },
                }),
            );
        });

        expect(beginAppleSignIn).toHaveBeenCalledWith('apple-id-token', CONST.LOCALES.FR, expect.objectContaining({gclid: 'test-gclid'}));
    });

    it('uses an already-available SDK without injecting a duplicate script and does not trust a stale loaded flag', () => {
        window.appleAuthScriptLoaded = true;
        const mockInit = jest.fn();
        window.AppleID = {auth: {init: mockInit}};
        const firstRender = renderWithBoundary();
        expect(getAppleScripts()).toHaveLength(0);
        expect(mockInit).toHaveBeenCalledTimes(1);
        firstRender.unmount();

        // Stale flag without global SDK still loads the script
        window.appleAuthScriptLoaded = true;
        delete window.AppleID;
        renderWithBoundary();
        expect(getAppleScripts()).toHaveLength(1);
    });

    it('reuses an in-flight script across remounts and ignores load after unmount', () => {
        const firstRender = renderWithBoundary();
        const scripts = getAppleScripts();
        expect(scripts).toHaveLength(1);

        firstRender.unmount();
        const secondRender = renderWithBoundary();
        expect(getAppleScripts()).toHaveLength(1);

        secondRender.unmount();
        dispatchScriptEvent(scripts[0], 'load');
        expect(mockLogWarn).not.toHaveBeenCalled();
    });
});
