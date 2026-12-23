import {act, cleanup, fireEvent, render, screen} from '@testing-library/react-native';

import BaseModal from '@components/Modal/BaseModal';
import ModalContext from '@components/Modal/ModalContext';
import type ReanimatedModalProps from '@components/Modal/ReanimatedModal/types';
import {PressableWithoutFeedback} from '@components/Pressable';
import FilterPopupButton from '@components/Search/FilterDropdowns/FilterPopupButton';
import type {ButtonComponentProps} from '@components/Search/FilterDropdowns/FilterPopupButton';
import Text from '@components/Text';

import type * as ResponsiveLayout from '@hooks/useResponsiveLayout';
import type * as SafeAreaPaddings from '@hooks/useSafeAreaPaddings';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';

import type * as NavigationCore from '@react-navigation/core';
import type {ReactNode} from 'react';
import type {ViewStyle} from 'react-native';
import type * as Reanimated from 'react-native-reanimated';

import React, {useContext} from 'react';
import {Dimensions, StyleSheet, View} from 'react-native';
import Onyx from 'react-native-onyx';

import waitForBatchedUpdatesWithAct from '../../utils/waitForBatchedUpdatesWithAct';

const SHEET_TEST_ID = 'FilterSheetContent';

let mockWindowSize = {windowWidth: 576, windowHeight: 864};
let mockSafeAreaPaddings = {paddingTop: 24, paddingBottom: 48};
let mockKeyboardOffset = -360;
let mockIsTablet = false;
let mockIsInLandscapeMode = false;
let mockLastReanimatedModalProps: ReanimatedModalProps | undefined;
let mockLastPopoverAvoidKeyboard: boolean | undefined;

jest.mock('@hooks/useResponsiveLayout', () => ({
    __esModule: true,
    default: () => ({
        ...jest.requireActual<typeof ResponsiveLayout>('@hooks/useResponsiveLayout').default(),
        isSmallScreenWidth: true,
        isInLandscapeMode: mockIsInLandscapeMode,
    }),
}));

jest.mock('@hooks/useWindowDimensions', () => jest.fn(() => mockWindowSize));

jest.mock('@hooks/useSafeAreaPaddings', () => ({
    __esModule: true,
    default: () => ({
        ...jest.requireActual<typeof SafeAreaPaddings>('@hooks/useSafeAreaPaddings').default(),
        paddingTop: mockSafeAreaPaddings.paddingTop,
        paddingBottom: mockSafeAreaPaddings.paddingBottom,
    }),
}));

jest.mock('@libs/isTablet', () => ({
    __esModule: true,
    default: () => mockIsTablet,
}));

jest.mock('react-native-keyboard-controller', () => ({
    useReanimatedKeyboardAnimation: () => ({
        height: {get: () => mockKeyboardOffset, value: mockKeyboardOffset},
        progress: {get: () => (mockKeyboardOffset < 0 ? 1 : 0), value: mockKeyboardOffset < 0 ? 1 : 0},
    }),
}));

jest.mock('@react-navigation/core', () => ({
    ...jest.requireActual<typeof NavigationCore>('@react-navigation/core'),
    useIsFocused: () => true,
}));

jest.mock('@hooks/usePopoverPosition', () => () => ({
    calculatePopoverPosition: () => Promise.resolve({horizontal: 0, vertical: 0}),
}));

jest.mock('@components/Modal/ReanimatedModal', () => ({
    __esModule: true,
    default: (props: ReanimatedModalProps) => {
        mockLastReanimatedModalProps = props;
        return props.isVisible ? props.children : null;
    },
}));

// Route PopoverWithMeasuredContent through the real BaseModal so the test exercises
// BaseModal's onContainerLayout -> ModalContext.modalWindowSize -> FilterPopupButton wiring.
jest.mock('@components/PopoverWithMeasuredContent', () => {
    const MockBaseModal = jest.requireActual<{default: typeof BaseModal}>('@components/Modal/BaseModal').default;
    const MockCONST = jest.requireActual<{default: typeof CONST}>('@src/CONST').default;
    return ({isVisible, avoidKeyboard, children}: {isVisible: boolean; avoidKeyboard?: boolean; children: ReactNode}) => {
        mockLastPopoverAvoidKeyboard = avoidKeyboard;
        if (!isVisible) {
            return null;
        }
        return (
            <MockBaseModal
                isVisible={isVisible}
                type={MockCONST.MODAL.MODAL_TYPE.BOTTOM_DOCKED}
            >
                {children}
            </MockBaseModal>
        );
    };
});

jest.mock('react-native-reanimated', () => {
    const reanimatedMock = jest.requireActual<typeof Reanimated>('react-native-reanimated/mock');
    return {
        ...reanimatedMock,
        useAnimatedStyle: (updater: () => ViewStyle) => updater(),
    };
});

type TestLayoutEvent = {
    nativeEvent: {
        layout: {
            x: number;
            y: number;
            width: number;
            height: number;
        };
    };
};

function createLayoutEvent(width: number, height: number): TestLayoutEvent {
    return {
        nativeEvent: {
            layout: {x: 0, y: 0, width, height},
        },
    };
}

function getOnContainerLayout(): ((event: TestLayoutEvent) => void) | undefined {
    const props: unknown = mockLastReanimatedModalProps;
    if (typeof props !== 'object' || props === null || !('onContainerLayout' in props)) {
        return undefined;
    }
    const candidate = props.onContainerLayout;
    if (typeof candidate !== 'function') {
        return undefined;
    }
    return (event: TestLayoutEvent) => {
        Reflect.apply(candidate, undefined, [event]);
    };
}

function triggerContainerLayout(width: number, height: number) {
    const onContainerLayout = getOnContainerLayout();
    act(() => {
        onContainerLayout?.(createLayoutEvent(width, height));
    });
}

function isViewStyle(value: unknown): value is ViewStyle {
    return typeof value === 'object' && value !== null;
}

function getSheetPaddingBottom() {
    let cur = screen.getByTestId(SHEET_TEST_ID).parent;
    while (cur) {
        const style: unknown = cur.props.style;
        const flattened: unknown = isViewStyle(style) || Array.isArray(style) ? StyleSheet.flatten(style) : undefined;
        if (isViewStyle(flattened) && flattened.flexShrink === 1 && typeof flattened.paddingBottom === 'number') {
            return flattened.paddingBottom;
        }
        cur = cur.parent;
    }
    return undefined;
}

async function renderAndOpenFilter() {
    const view = render(
        <FilterPopupButton
            PopoverComponent={() => (
                <View testID={SHEET_TEST_ID}>
                    <Text>Filter content</Text>
                </View>
            )}
            renderButton={({onPress}: ButtonComponentProps) => (
                <PressableWithoutFeedback
                    role={CONST.ROLE.BUTTON}
                    accessibilityLabel="Open filter"
                    sentryLabel={CONST.SENTRY_LABEL.TEST.LABEL}
                    onPress={onPress}
                />
            )}
        />,
    );
    fireEvent.press(screen.getByLabelText('Open filter'));
    await waitForBatchedUpdatesWithAct();
    return view;
}

function rerenderFilter(rerender: (element: React.ReactElement) => void) {
    rerender(
        <FilterPopupButton
            PopoverComponent={() => (
                <View testID={SHEET_TEST_ID}>
                    <Text>Filter content</Text>
                </View>
            )}
            renderButton={({onPress}: ButtonComponentProps) => (
                <PressableWithoutFeedback
                    role={CONST.ROLE.BUTTON}
                    accessibilityLabel="Open filter"
                    sentryLabel={CONST.SENTRY_LABEL.TEST.LABEL}
                    onPress={onPress}
                />
            )}
        />,
    );
}

describe('FilterPopupButton keyboard padding', () => {
    let dimensionsGetSpy: jest.SpyInstance;

    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(() => {
        mockWindowSize = {windowWidth: 576, windowHeight: 864};
        mockSafeAreaPaddings = {paddingTop: 24, paddingBottom: 48};
        mockKeyboardOffset = -360;
        mockIsTablet = false;
        mockIsInLandscapeMode = false;
        mockLastReanimatedModalProps = undefined;
        mockLastPopoverAvoidKeyboard = undefined;
        // Simulate HybridApp where Activity Dimensions.get('window').height excludes status + navigation bars.
        dimensionsGetSpy = jest.spyOn(Dimensions, 'get').mockReturnValue({
            width: 576,
            height: 792,
            scale: 1.25,
            fontScale: 1,
        });
    });

    afterEach(() => {
        dimensionsGetSpy.mockRestore();
        cleanup();
    });

    it('pads the full keyboard height when the modal dialog window extends behind the navigation bar even if Dimensions.get(window) excludes system bars', async () => {
        // Given a HybridApp phone with a 3-button nav bar (48dp) where Dimensions.get('window').height is 792 (< 864)
        await renderAndOpenFilter();

        // When the translucent bottom-docked modal container fills the full 576x864 screen
        triggerContainerLayout(576, 864);

        // Then the sheet pads the full 360dp keyboard height so Apply is never obscured behind the keyboard
        expect(mockLastPopoverAvoidKeyboard).toBe(false);
        expect(getSheetPaddingBottom()).toBe(360);
    });

    it('subtracts the navigation bar overlap when the modal dialog window genuinely stops above the navigation bar', async () => {
        // Given an Android 12 HybridApp modal inset by both the 24dp status bar and 48dp navigation bar
        mockWindowSize = {windowWidth: 411, windowHeight: 914};
        mockKeyboardOffset = -334;
        dimensionsGetSpy.mockReturnValue({width: 411, height: 842, scale: 2.625, fontScale: 1});
        await renderAndOpenFilter();

        // When the modal dialog container itself reports 411x842
        triggerContainerLayout(411, 842);

        // Then the 48dp nav bar already below the modal is subtracted so the sheet sits flush on the keyboard
        expect(getSheetPaddingBottom()).toBe(286);
    });

    it('pads the full keyboard height when the modal starts below the status bar and extends behind the navigation bar', async () => {
        // Given a modal starting below the 24dp status bar and extending to the bottom of the 914dp frame
        mockWindowSize = {windowWidth: 411, windowHeight: 914};
        mockKeyboardOffset = -334;
        await renderAndOpenFilter();

        triggerContainerLayout(411, 890);

        expect(getSheetPaddingBottom()).toBe(334);
    });

    it('falls back to frameHeight before the modal container has been measured', async () => {
        // Given Dimensions.get('window').height excludes system bars and no container onLayout has arrived yet
        await renderAndOpenFilter();

        // Then padding never under-compensates for the keyboard
        expect(getSheetPaddingBottom()).toBe(360);
    });

    it('handles portrait-to-landscape rotation without stale width dips and restores padding when the keyboard dismisses', async () => {
        // Given an open inset portrait modal with the keyboard shown
        mockWindowSize = {windowWidth: 411, windowHeight: 914};
        mockKeyboardOffset = -334;
        const {rerender} = await renderAndOpenFilter();
        triggerContainerLayout(411, 842);
        expect(getSheetPaddingBottom()).toBe(286);

        // When rotating to landscape before the modal container emits its new layout (width mismatch)
        mockWindowSize = {windowWidth: 914, windowHeight: 411};
        mockSafeAreaPaddings = {paddingTop: 24, paddingBottom: 0};
        mockKeyboardOffset = -200;
        mockIsInLandscapeMode = true;
        rerenderFilter(rerender);
        expect(getSheetPaddingBottom()).toBe(200);

        // And once the landscape container layout arrives
        triggerContainerLayout(914, 387);
        expect(getSheetPaddingBottom()).toBe(200);

        // When the keyboard closes in landscape
        mockKeyboardOffset = 0;
        rerenderFilter(rerender);
        expect(getSheetPaddingBottom()).toBe(0);

        // When rotating back to portrait with keyboard closed
        mockWindowSize = {windowWidth: 411, windowHeight: 914};
        mockSafeAreaPaddings = {paddingTop: 24, paddingBottom: 48};
        mockIsInLandscapeMode = false;
        rerenderFilter(rerender);
        triggerContainerLayout(411, 914);
        expect(getSheetPaddingBottom()).toBe(48);
    });

    it('leaves tablet popovers on avoidKeyboard', async () => {
        mockIsTablet = true;
        await renderAndOpenFilter();

        expect(mockLastPopoverAvoidKeyboard).toBe(true);
    });

    it('only attaches onContainerLayout for bottom-docked modals and ignores zero-size or sub-pixel updates', () => {
        const observedSizes: unknown[] = [];
        function ModalSizeReader() {
            const context: unknown = useContext(ModalContext);
            observedSizes.push(typeof context === 'object' && context !== null && 'modalWindowSize' in context ? context.modalWindowSize : undefined);
            return null;
        }

        const {rerender} = render(
            <BaseModal
                isVisible
                type={CONST.MODAL.MODAL_TYPE.CENTERED}
            >
                <ModalSizeReader />
            </BaseModal>,
        );
        expect(getOnContainerLayout()).toBeUndefined();

        rerender(
            <BaseModal
                isVisible
                type={CONST.MODAL.MODAL_TYPE.BOTTOM_DOCKED}
            >
                <ModalSizeReader />
            </BaseModal>,
        );
        const onContainerLayout = getOnContainerLayout();
        expect(onContainerLayout).toBeDefined();

        const countBeforeInvalid = observedSizes.length;
        act(() => {
            onContainerLayout?.(createLayoutEvent(0, 0));
        });
        expect(observedSizes.length).toBe(countBeforeInvalid);

        act(() => {
            onContainerLayout?.(createLayoutEvent(576, 864));
        });
        expect(observedSizes.at(-1)).toEqual({width: 576, height: 864});

        const countBeforeJitter = observedSizes.length;
        act(() => {
            onContainerLayout?.(createLayoutEvent(576.5, 864.5));
        });
        expect(observedSizes.length).toBe(countBeforeJitter);
    });
});
