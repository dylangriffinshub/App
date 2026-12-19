import {render, screen} from '@testing-library/react-native';

import type LottieType from '@components/Lottie';
import type DotLottieAnimation from '@components/LottieAnimations/types';

import CONST from '@src/CONST';

import type {ValueOf} from 'type-fest';

import React from 'react';

type NativeLottieProps = {
    source?: unknown;
    autoPlay?: boolean;
    loop?: boolean;
};

type SplashScreenState = ValueOf<typeof CONST.BOOT_SPLASH_STATE>;

let mockSplashScreenState: SplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;
let mockNativeLottieRenders: NativeLottieProps[] = [];

jest.mock('@hooks/useAppState', () => () => ({isBackground: false}));
jest.mock('@hooks/useNetwork', () => () => ({isOffline: false}));
jest.mock('@hooks/useThemeStyles', () => () => ({
    aspectRatioLottie: (animation: DotLottieAnimation) => ({aspectRatio: animation.w / animation.h}),
}));
jest.mock('@libs/Accessibility', () => ({
    useReducedMotion: () => false,
}));
jest.mock('@libs/Browser', () => ({
    getBrowser: () => '',
    isMobile: () => true,
}));
jest.mock('@libs/Navigation/helpers/isSideModalNavigator', () => () => false);
jest.mock('@libs/Navigation/TransitionTracker', () => ({
    runAfterTransitions: () => ({cancel: jest.fn()}),
}));
jest.mock('@src/SplashScreenStateContext', () => ({
    useSplashScreenState: () => ({splashScreenState: mockSplashScreenState}),
}));
jest.mock('lottie-react-native', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const {View} = require('react-native');
    return (props: NativeLottieProps) => {
        mockNativeLottieRenders.push({source: props.source, autoPlay: props.autoPlay, loop: props.loop});
        return <View testID="MockNativeLottieView" />;
    };
});
jest.mock('@components/Lottie/LottieView', () => jest.requireActual<Record<string, unknown>>('@components/Lottie/LottieView/index.native.tsx'));

const Lottie = require<{default: typeof LottieType}>('@components/Lottie').default;

const fastMoneyAnimation: DotLottieAnimation = {
    file: 42,
    w: 375,
    h: 240,
};

describe('Lottie native splash-screen guard', () => {
    beforeEach(() => {
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;
        mockNativeLottieRenders = [];
    });

    it('waits until the native boot splash screen is hidden before mounting lottie-react-native', () => {
        // Given the native boot splash screen is still visible (issue #34696)
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.VISIBLE;
        const {rerender} = render(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
            />,
        );

        // Then the native Lottie view stays unmounted behind the splash screen
        expect(screen.queryByTestId('MockNativeLottieView')).toBeNull();
        expect(screen.getByTestId(CONST.LOTTIE_VIEW_TEST_ID)).toBeOnTheScreen();

        // When the boot splash finishes hiding
        mockSplashScreenState = CONST.BOOT_SPLASH_STATE.HIDDEN;
        rerender(
            <Lottie
                source={fastMoneyAnimation}
                loop
                autoPlay
            />,
        );

        // Then the native Lottie view mounts with source.file immediately
        expect(screen.getByTestId('MockNativeLottieView')).toBeOnTheScreen();
        expect(mockNativeLottieRenders).toEqual([{source: 42, autoPlay: true, loop: true}]);
    });
});
