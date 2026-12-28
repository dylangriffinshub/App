import {act, fireEvent, render, screen} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import DatePickerModal from '@components/DatePicker/DatePickerModal';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import OnyxListItemProvider from '@components/OnyxListItemProvider';
import type * as PopoverWeb from '@components/Popover/index';
import EditableDateCell from '@components/Search/SearchList/ListItem/EditableDateCell';

import useResponsiveLayout from '@hooks/useResponsiveLayout';

import ONYXKEYS from '@src/ONYXKEYS';

import type {ComponentType, ReactNode} from 'react';
import type * as ReactDOM from 'react-dom';
import type {ViewProps} from 'react-native';

import React from 'react';
import {StyleSheet, View} from 'react-native';
import Onyx from 'react-native-onyx';

import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

type MockRoute = {
    key: string;
    name: string;
    params?: Record<string, unknown>;
};

let mockCurrentRoute: MockRoute = {
    key: 'Search_Root-1',
    name: 'Search_Root',
    params: {q: 'type:expense sortBy:date sortOrder:desc'},
};
let mockNavigationStateListeners: Array<() => void> = [];

// Resolve the web Popover implementation so the real subscribeToRootNavigation dismissal effect runs in Jest.
jest.mock('@components/Popover', () => jest.requireActual<typeof PopoverWeb>('../../src/components/Popover/index.tsx'));

jest.mock('react-dom', () => ({
    ...jest.requireActual<typeof ReactDOM>('react-dom'),
    createPortal: (children: ReactNode) => children,
}));

jest.mock('@components/Hoverable', () => ({
    __esModule: true,
    default: ({children}: {children: ((isHovered: boolean) => ReactNode) | ReactNode}) => (typeof children === 'function' ? children(true) : children),
}));

// react-test-renderer host nodes do not invoke native measureInWindow callbacks, so attach one to anchorRef.
jest.mock('@components/EditableCell/EditableCell', () => {
    const actualReact = jest.requireActual<typeof React>('react');
    const actualModule = jest.requireActual<{default: ComponentType<Record<string, unknown>>}>('@components/EditableCell/EditableCell');
    const ActualEditableCell = actualModule.default;

    return {
        __esModule: true,
        default: function WrappedEditableCell({
            isEditing,
            anchorRef,
            ...rest
        }: {
            isEditing?: boolean;
            anchorRef?: {current: {measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void} | null};
        }) {
            actualReact.useLayoutEffect(() => {
                const anchor = anchorRef?.current;
                if (!isEditing || !anchor) {
                    return;
                }
                anchor.measureInWindow = (cb) => {
                    cb(100, 100, 80, 32);
                };
            }, [isEditing, anchorRef]);
            return actualReact.createElement(ActualEditableCell, {isEditing, anchorRef, ...rest});
        },
    };
});

jest.mock('@components/Modal', () => {
    const {createElement} = jest.requireActual<typeof React>('react');
    const {View: MockView} = jest.requireActual<{View: ComponentType<ViewProps>}>('react-native');
    return jest.fn(({isVisible, children}: {isVisible: boolean; children: ReactNode}) => (isVisible ? createElement(MockView, {testID: 'popover-modal'}, children) : null));
});

jest.mock('@components/DatePicker/CalendarPicker/MonthPickerModal', () => jest.fn(() => null));

jest.mock('@components/DatePicker/CalendarPicker/YearPickerModal', () => {
    const {createElement} = jest.requireActual<typeof React>('react');
    const {Pressable: MockPressable, Text: MockText} = jest.requireActual<{
        Pressable: ComponentType<{testID?: string; onPress?: () => void; children?: ReactNode}>;
        Text: ComponentType<{children?: ReactNode}>;
    }>('react-native');
    return jest.fn(({isVisible, onClose}: {isVisible: boolean; onClose?: () => void}) =>
        isVisible ? createElement(MockPressable, {testID: 'mock-year-picker-close', onPress: onClose}, createElement(MockText, null, 'Close Year')) : null,
    );
});

jest.mock('@libs/Navigation/Navigation', () => ({
    isNavigationReady: jest.fn(() => Promise.resolve()),
}));

jest.mock('@libs/Navigation/navigationRef', () => ({
    getCurrentRoute: jest.fn(() => mockCurrentRoute),
}));

jest.mock('@libs/Navigation/helpers/subscribeToRootNavigation', () =>
    jest.fn((listener: () => void) => {
        mockNavigationStateListeners.push(listener);
        return () => {
            mockNavigationStateListeners = mockNavigationStateListeners.filter((existing) => existing !== listener);
        };
    }),
);

jest.mock('@hooks/useSidePanelState', () => jest.fn(() => ({isSidePanelTransitionEnded: true})));
jest.mock('@hooks/useResponsiveLayout', () => jest.fn());
jest.mock('@libs/TooltipRefManager', () => ({hideTooltip: jest.fn()}));

const mockedUseResponsiveLayout = jest.mocked(useResponsiveLayout);

async function emitNavigationState(nextRoute: MockRoute) {
    mockCurrentRoute = nextRoute;
    await act(async () => {
        const listeners = mockNavigationStateListeners.slice();
        for (const listener of listeners) {
            listener();
        }
    });
    await waitForBatchedUpdatesWithAct();
}

async function openEditableDateCalendar(onSave = jest.fn()) {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
        rafCallbacks.push(callback);
        return rafCallbacks.length;
    });

    try {
        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
                <EditableDateCell
                    date="2026-12-29"
                    showTooltip={false}
                    isLargeScreenWidth
                    canEdit
                    onSave={onSave}
                />
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        fireEvent.press(screen.getByLabelText('Edit'));
        await waitForBatchedUpdatesWithAct();

        await act(async () => {
            while (rafCallbacks.length > 0) {
                rafCallbacks.shift()?.(0);
            }
        });
        await waitForBatchedUpdatesWithAct();

        // Trigger PopoverWithMeasuredContent's initial measurement so the real Popover mounts.
        const measuringView = screen.UNSAFE_getAllByType(View).find((node) => {
            const props = node.props as ViewProps;
            return typeof props.onLayout === 'function' && StyleSheet.flatten(props.style)?.opacity === 0;
        });
        if (measuringView) {
            fireEvent(measuringView, 'layout', {nativeEvent: {layout: {width: 300, height: 320}}});
            await waitForBatchedUpdatesWithAct();
        }
    } finally {
        rafSpy.mockRestore();
    }

    return onSave;
}

describe('EditableDateCell browser navigation dismissal', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(() => {
        mockCurrentRoute = {
            key: 'Search_Root-1',
            name: 'Search_Root',
            params: {q: 'type:expense sortBy:date sortOrder:desc'},
        };
        mockNavigationStateListeners = [];
        mockedUseResponsiveLayout.mockReturnValue({
            isLargeScreenWidth: true,
            shouldUseNarrowLayout: false,
            isSmallScreenWidth: false,
            isMediumScreenWidth: false,
            isExtraSmallScreenWidth: false,
            isExtraSmallScreenHeight: false,
            isExtraLargeScreenWidth: true,
            isSmallScreen: false,
            isInNarrowPaneModal: false,
            onboardingIsMediumOrLargerScreenWidth: true,
            isInLandscapeMode: false,
        });
    });

    afterEach(async () => {
        await act(async () => {
            await Onyx.clear();
        });
        jest.clearAllMocks();
    });

    it('closes the calendar when browser Back leaves the page after opening and closing YearPickerModal', async () => {
        const onSave = await openEditableDateCalendar();
        expect(screen.getByTestId('popover-modal')).toBeOnTheScreen();

        // Opening YearPickerModal only changes history (TOGGLE_MODAL_WITH_HISTORY); focused route stays unchanged.
        fireEvent.press(screen.getByTestId('currentYearButton'));
        await waitForBatchedUpdatesWithAct();
        expect(screen.getByTestId('mock-year-picker-close')).toBeOnTheScreen();
        await emitNavigationState(mockCurrentRoute);
        expect(screen.getByTestId('popover-modal')).toBeOnTheScreen();

        // Closing YearPickerModal also leaves the focused route unchanged, so the calendar stays open.
        fireEvent.press(screen.getByTestId('mock-year-picker-close'));
        await waitForBatchedUpdatesWithAct();
        expect(screen.queryByTestId('mock-year-picker-close')).not.toBeOnTheScreen();
        await emitNavigationState(mockCurrentRoute);
        expect(screen.getByTestId('popover-modal')).toBeOnTheScreen();

        // Pressing browser Back navigates to another route, so the calendar must close without saving.
        await emitNavigationState({key: 'Settings_About-2', name: 'Settings_About'});
        expect(screen.queryByTestId('popover-modal')).not.toBeOnTheScreen();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('closes the calendar when browser Back leaves the page without opening YearPickerModal', async () => {
        const onSave = await openEditableDateCalendar();
        expect(screen.getByTestId('popover-modal')).toBeOnTheScreen();

        await emitNavigationState({key: 'Settings_About-2', name: 'Settings_About'});
        expect(screen.queryByTestId('popover-modal')).not.toBeOnTheScreen();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('closes the calendar when browser Back changes route params on the same screen', async () => {
        const onSave = await openEditableDateCalendar();
        expect(screen.getByTestId('popover-modal')).toBeOnTheScreen();

        await emitNavigationState({
            key: 'Search_Root-1',
            name: 'Search_Root',
            params: {q: 'type:expense-report sortBy:date sortOrder:desc'},
        });
        expect(screen.queryByTestId('popover-modal')).not.toBeOnTheScreen();
        expect(onSave).not.toHaveBeenCalled();
    });

    it('keeps DatePickerModal open on browser navigation when explicitly opted out with false', async () => {
        const onClose = jest.fn();
        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
                <DatePickerModal
                    inputID="ExplicitOptOut"
                    value="2026-12-29"
                    anchorPosition={{horizontal: 100, vertical: 100}}
                    isVisible
                    onClose={onClose}
                    shouldCloseWhenBrowserNavigationChanged={false}
                />
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        await emitNavigationState({key: 'Settings_About-2', name: 'Settings_About'});
        expect(onClose).not.toHaveBeenCalled();
    });
});
