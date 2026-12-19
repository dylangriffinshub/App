import {act, render, screen} from '@testing-library/react-native';

import type LottieType from '@components/Lottie';
import type DotLottieAnimation from '@components/LottieAnimations/types';

import CONST from '@src/CONST';

import type {ValueOf} from 'type-fest';

import React, {Profiler} from 'react';

type DotLottieRenderProps = {
    src?: string;
    autoplay?: boolean;
    loop?: boolean;
};

type SplashScreenState = ValueOf<typeof CONST.BOOT_SPLASH_STATE>;

let mockSplashScreenState: SplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;
let mockIsBackground = false;
let mockIsReducedMotion = false;
let mockDotLottieRenders: DotLottieRenderProps[] = [];
let mockPendingTransitionCallback: (() => void) | null = null;
const mockCancelTransition = jest.fn();

jest.mock('@hooks/useAppState', () => () => ({isBackground: mockIsBackground}));
jest.mock('@hooks/useNetwork', () => () => ({isOffline: false}));
jest.mock('@hooks/useThemeStyles', () => () => ({
    aspectRatioLottie: (animation: DotLottieAnimation) => ({aspectRatio: animation.w / animation.h}),
}));
jest.mock('@libs/Accessibility', () => ({
    useReducedMotion: () => mockIsReducedMotion,
}));
jest.mock('@libs/Browser', () => ({
    getBrowser: () => 'chrome',
    isMobile: () => false,
}));
jest.mock('@libs/Navigation/helpers/isSideModalNavigator', () => () => false);
jest.mock('@libs/Navigation/TransitionTracker', () => ({
    runAfterTransitions: ({callback}: {callback: () => void}) => {
        mockPendingTransitionCallback = callback;
        return {cancel: mockCancelTransition};
    },
}));
jest.mock('@src/SplashScreenStateContext', () => ({
    useSplashScreenState: () => ({splashScreenState: mockSplashScreenState}),
}));
jest.mock('@lottiefiles/dotlottie-react', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const {View} = require('react-native');
    return {
        DotLottieReact: (props: DotLottieRenderProps) => {
            mockDotLottieRenders.push({src: props.src, autoplay: props.autoplay, loop: props.loop});
            return <View testID="MockDotLottieReact" />;
        },
        setWasmUrl: jest.fn(),
    };
});
// Jest (jest-expo) resolves `.native` by default; load the web LottieView explicitly to test web behavior.
jest.mock('@components/Lottie/LottieView', () => jest.requireActual<Record<string, unknown>>('@components/Lottie/LottieView/index.tsx'));

const Lottie = require<{default: typeof LottieType}>('@components/Lottie').default;

const fastMoneyAnimation: DotLottieAnimation = {
    file: 'FastMoney.lottie',
    w: 375,
    h: 240,
};

const safeAnimation: DotLottieAnimation = {
    file: 'Safe.lottie',
    w: 625,
    h: 400,
};

describe('Lottie web splash and initial-mount loading', () => {
    beforeEach(() => {
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;
        mockIsBackground = false;
        mockIsReducedMotion = false;
        mockDotLottieRenders = [];
        mockPendingTransitionCallback = null;
        mockCancelTransition.mockClear();
    });

    it('mounts DotLottieReact immediately on web while the boot splash screen is still visible', () => {
        // Given a cold web load of /bank-account/new where the CSS splash overlay has not finished fading out yet
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;

        // When Lottie mounts without interaction deferral (desktop/wide layout)
        render(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
            />,
        );

        // Then DotLottieReact starts loading immediately behind the splash overlay instead of rendering a blank fallback View
        expect(screen.getByTestId('MockDotLottieReact')).toBeOnTheScreen();
        expect(mockDotLottieRenders).toEqual([{src: 'FastMoney.lottie', autoplay: true, loop: true}]);
    });

    it('passes source.file synchronously on mount and updates without a stale render frame', () => {
        // Given the splash screen is already hidden (e.g. client-side navigation to /bank-account/new)
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.HIDDEN;
        const onRender = jest.fn();

        // When Lottie mounts with FastMoney
        const {rerender} = render(
            <Profiler
                id="lottie-web"
                onRender={onRender}
            >
                <Lottie
                    source={fastMoneyAnimation}
                    loop
                    autoPlay
                />
            </Profiler>,
        );

        // Then only one commit occurs and DotLottieReact immediately receives FastMoney
        expect(onRender).toHaveBeenCalledTimes(1);
        expect(mockDotLottieRenders).toEqual([{src: 'FastMoney.lottie', autoplay: true, loop: true}]);

        // When the animation source changes
        onRender.mockClear();
        mockDotLottieRenders = [];
        rerender(
            <Profiler
                id="lottie-web"
                onRender={onRender}
            >
                <Lottie
                    source={safeAnimation}
                    loop
                    autoPlay
                />
            </Profiler>,
        );

        // Then only one commit occurs with the new source and no stale FastMoney render
        expect(onRender).toHaveBeenCalledTimes(1);
        expect(mockDotLottieRenders).toEqual([{src: 'Safe.lottie', autoplay: true, loop: true}]);
    });

    it('still defers mounting on web when shouldLoadAfterInteractions is true', () => {
        // Given a screen that opts into interaction deferral (e.g. narrow/mWeb layout or anonymous sign-in)
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;

        // When Lottie mounts before transitions finish
        render(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
                shouldLoadAfterInteractions
            />,
        );

        // Then DotLottieReact waits until TransitionTracker signals completion
        expect(screen.queryByTestId('MockDotLottieReact')).toBeNull();
        expect(screen.getByTestId(CONST.LOTTIE_VIEW_TEST_ID)).toBeOnTheScreen();

        act(() => {
            mockPendingTransitionCallback?.();
        });

        expect(screen.getByTestId('MockDotLottieReact')).toBeOnTheScreen();
        expect(mockDotLottieRenders).toEqual([{src: 'FastMoney.lottie', autoplay: true, loop: true}]);
    });

    it('keeps background suppression and reduced-motion autoplay handling intact on web', () => {
        // Given the splash screen is hidden and the app is in the background
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.HIDDEN;
        mockIsBackground = true;
        const {rerender} = render(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
            />,
        );
        expect(screen.queryByTestId('MockDotLottieReact')).toBeNull();

        // When the app returns to the foreground with reduced motion enabled
        mockIsBackground = false;
        mockIsReducedMotion = true;
        rerender(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
            />,
        );

        // Then DotLottieReact mounts with autoplay disabled
        expect(screen.getByTestId('MockDotLottieReact')).toBeOnTheScreen();
        expect(mockDotLottieRenders.at(-1)).toEqual({src: 'FastMoney.lottie', autoplay: false, loop: true});
    });
});
