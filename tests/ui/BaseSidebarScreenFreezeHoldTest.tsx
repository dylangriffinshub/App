import {act, render, screen} from '@testing-library/react-native';

import type useOnyx from '@hooks/useOnyx';

import ScreenFreezeWrapper from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigatorComponent/ScreenFreezeWrapper';
import {useScreenFreezeContext} from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigatorComponent/ScreenFreezeWrapper/ScreenFreezeContext';

import BaseSidebarScreen from '@pages/inbox/sidebar/BaseSidebarScreen';

import ONYXKEYS from '@src/ONYXKEYS';

import type {PropsWithChildren} from 'react';

import React, {useLayoutEffect} from 'react';
import {View} from 'react-native';
import Onyx from 'react-native-onyx';

// Capture whether ScreenFreezeWrapper freezes its subtree instead of suspending it, and stop delivering
// child updates while frozen so assertions reflect the real react-freeze contract.
jest.mock('react-freeze', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {View: MockView} = jest.requireActual<{View: typeof View}>('react-native');

    return {
        Freeze: function MockFreeze({freeze, children}: PropsWithChildren<{freeze: boolean}>) {
            const snapshotRef = ReactModule.useRef<React.ReactNode>(children);
            if (!freeze) {
                snapshotRef.current = children;
            }
            return ReactModule.createElement(MockView, {testID: 'screen-freeze', accessibilityLabel: String(freeze)}, snapshotRef.current);
        },
    };
});

jest.mock('@components/AlwaysPaintedView', () => {
    return function MockAlwaysPaintedView({children}: PropsWithChildren) {
        return children;
    };
});

jest.mock('@components/ScreenWrapper', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {View: MockView} = jest.requireActual<{View: typeof View}>('react-native');

    return function MockScreenWrapper({children}: {children: (args: {insets: Record<string, number>}) => React.ReactNode}) {
        return ReactModule.createElement(MockView, {testID: 'base-sidebar-screen'}, children({insets: {}}));
    };
});

jest.mock('@components/Navigation/TopBarWithLoadingBar', () => () => null);
jest.mock('@pages/inbox/sidebar/InboxTabSelector', () => () => null);
jest.mock('@components/OptionsListSkeletonView', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {View: MockView} = jest.requireActual<{View: typeof View}>('react-native');
    return () => ReactModule.createElement(MockView, {testID: 'sidebar-skeleton'});
});

// Reads the deferred compute flag so we can assert whether a covered BaseSidebarScreen receives
// the transition to ready data instead of staying trapped on its startup placeholder.
jest.mock('@pages/inbox/sidebar/SidebarLinksData', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {View: MockView} = jest.requireActual<{View: typeof View}>('react-native');
    const useOnyxHook = jest.requireActual<{default: typeof useOnyx}>('@hooks/useOnyx').default;
    const onyxKeys = jest.requireActual<{default: typeof ONYXKEYS}>('@src/ONYXKEYS').default;

    return function MockSidebarLinksData() {
        const [isDeferred] = useOnyxHook(onyxKeys.RAM_ONLY_IS_REPORT_ATTRIBUTES_COMPUTE_DEFERRED);
        return ReactModule.createElement(MockView, {testID: isDeferred ? 'sidebar-pending' : 'sidebar-ready'});
    };
});

function isFrozen(): boolean {
    return screen.getByTestId('screen-freeze').props.accessibilityLabel === 'true';
}

function flushFreezeWindow() {
    act(() => {
        jest.advanceTimersByTime(600);
    });
}

function FreezeDeferProbe() {
    const {registerFreezeDefer} = useScreenFreezeContext();
    useLayoutEffect(() => registerFreezeDefer(), [registerFreezeDefer]);
    return <View testID="defer-probe" />;
}

function FreezeHoldProbe({active, doubleRelease = false}: {active: boolean; doubleRelease?: boolean}) {
    const {registerFreezeHold} = useScreenFreezeContext();
    useLayoutEffect(() => {
        if (!active) {
            return;
        }
        const release = registerFreezeHold();
        return () => {
            release();
            if (doubleRelease) {
                release();
            }
        };
    }, [active, doubleRelease, registerFreezeHold]);
    return <View testID="hold-probe" />;
}

describe('BaseSidebarScreen native freeze hold', () => {
    let originalRequestAnimationFrame: typeof globalThis.requestAnimationFrame;
    let originalCancelAnimationFrame: typeof globalThis.cancelAnimationFrame;

    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        originalRequestAnimationFrame = globalThis.requestAnimationFrame;
        originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
        globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
            callback(0);
            return 1;
        };
        globalThis.cancelAnimationFrame = () => {};

        await act(async () => {
            await Onyx.clear();
        });
        jest.useFakeTimers({doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate']});
    });

    afterEach(() => {
        jest.useRealTimers();
        globalThis.requestAnimationFrame = originalRequestAnimationFrame;
        globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
    });

    it('keeps a covered BaseSidebarScreen unfrozen until deferred report attributes compute finishes, then freezes it', async () => {
        // Given a cold relaunch onto a chat where the Inbox mounts behind the chat while report attributes compute is deferred
        await act(async () => {
            await Onyx.multiSet({
                [ONYXKEYS.HAS_LOADED_APP]: true,
                [ONYXKEYS.IS_LOADING_APP]: false,
                [ONYXKEYS.RAM_ONLY_IS_REPORT_ATTRIBUTES_COMPUTE_DEFERRED]: true,
            });
        });

        const {rerender} = render(
            <ScreenFreezeWrapper isScreenBlurred>
                <BaseSidebarScreen />
            </ScreenFreezeWrapper>,
        );

        // When more than FREEZE_DELAY_MS passes before the splash screen releases report attributes computation
        flushFreezeWindow();

        // Then BaseSidebarScreen is still unfrozen on its pending state rather than frozen behind the chat
        expect(isFrozen()).toBe(false);
        expect(screen.getByTestId('sidebar-pending')).toBeOnTheScreen();

        // When the splash screen hides and releases report attributes computation while the chat is still on top
        await act(async () => {
            await Onyx.set(ONYXKEYS.RAM_ONLY_IS_REPORT_ATTRIBUTES_COMPUTE_DEFERRED, null);
        });

        // Then the covered Inbox immediately receives and renders the ready state before the user swipes back
        expect(isFrozen()).toBe(false);
        expect(screen.getByTestId('sidebar-ready')).toBeOnTheScreen();
        expect(screen.queryByTestId('sidebar-pending')).not.toBeOnTheScreen();

        // And once the settle window passes with the chat still covering it, the populated Inbox freezes normally
        flushFreezeWindow();
        expect(isFrozen()).toBe(true);

        // And popping back to the Inbox immediately unfreezes it
        rerender(
            <ScreenFreezeWrapper isScreenBlurred={false}>
                <BaseSidebarScreen />
            </ScreenFreezeWrapper>,
        );
        expect(isFrozen()).toBe(false);
    });

    it('still freezes a covered BaseSidebarScreen promptly when report attributes compute is not deferred', async () => {
        await act(async () => {
            await Onyx.multiSet({
                [ONYXKEYS.HAS_LOADED_APP]: true,
                [ONYXKEYS.IS_LOADING_APP]: false,
                [ONYXKEYS.RAM_ONLY_IS_REPORT_ATTRIBUTES_COMPUTE_DEFERRED]: null,
            });
        });

        render(
            <ScreenFreezeWrapper isScreenBlurred>
                <BaseSidebarScreen />
            </ScreenFreezeWrapper>,
        );

        expect(isFrozen()).toBe(false);
        flushFreezeWindow();
        expect(isFrozen()).toBe(true);
    });

    it('does not let registerFreezeDefer block native freezing indefinitely', () => {
        render(
            <ScreenFreezeWrapper isScreenBlurred>
                <FreezeDeferProbe />
            </ScreenFreezeWrapper>,
        );

        flushFreezeWindow();
        expect(isFrozen()).toBe(true);
    });

    it('treats duplicate hold releases idempotently and freezes after unmount releases the final hold', () => {
        const {rerender} = render(
            <ScreenFreezeWrapper isScreenBlurred>
                <FreezeHoldProbe
                    active
                    doubleRelease
                />
                <FreezeHoldProbe active />
            </ScreenFreezeWrapper>,
        );

        flushFreezeWindow();
        expect(isFrozen()).toBe(false);

        // Releasing the first hold twice must not drop the second active hold
        rerender(
            <ScreenFreezeWrapper isScreenBlurred>
                <FreezeHoldProbe
                    active={false}
                    doubleRelease
                />
                <FreezeHoldProbe active />
            </ScreenFreezeWrapper>,
        );

        flushFreezeWindow();
        expect(isFrozen()).toBe(false);

        // Unmounting the remaining holder releases the final hold and allows freezing after the delay window
        rerender(
            <ScreenFreezeWrapper isScreenBlurred>
                <View testID="replacement" />
            </ScreenFreezeWrapper>,
        );

        flushFreezeWindow();
        expect(isFrozen()).toBe(true);
    });
});
