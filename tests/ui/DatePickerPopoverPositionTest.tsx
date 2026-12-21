import {act, fireEvent, render, screen} from '@testing-library/react-native';

import DatePicker from '@components/DatePicker';
import type {PopoverAnchorPosition} from '@components/Modal/types';

import CONST from '@src/CONST';

import type {ReactElement} from 'react';
import type {LayoutChangeEvent} from 'react-native';

import React from 'react';

import createMock from '../utils/createMock';
import {getViewPrototype} from '../utils/ReactNativeMockUtils';

const WINDOW_WIDTH = 1200;
const PADDING = 8;
const ANCHOR_X = 100;
const ANCHOR_WIDTH = 250;
const ANCHOR_HEIGHT = 52;
const FIVE_ROW_HEIGHT = 340;
const SIX_ROW_HEIGHT = 385;

let mockWindowHeight = 600;
let mockAnchorY = 480;
let mockPopoverAnchorPosition: PopoverAnchorPosition | undefined;
let mockPopoverIsVisible: boolean | undefined;
let mockMeasurePopover: ((event: LayoutChangeEvent) => void) | undefined;

jest.mock('@hooks/useAutoFocusInput', () => jest.fn(() => ({inputCallbackRef: jest.fn(), cancelAutoFocus: jest.fn()})));
jest.mock('@hooks/useWindowDimensions', () => () => ({
    windowWidth: WINDOW_WIDTH,
    windowHeight: mockWindowHeight,
}));
jest.mock('@hooks/useResponsiveLayout', () => () => ({
    isSmallScreenWidth: false,
    shouldUseNarrowLayout: false,
    isInNarrowPaneModal: false,
    isInLandscapeMode: false,
}));
jest.mock('@components/DatePicker/CalendarPicker/MonthPickerModal', () => jest.fn(() => null));
jest.mock('@components/DatePicker/CalendarPicker/YearPickerModal', () => jest.fn(() => null));
jest.mock('@hooks/useLocalize', () => jest.fn(() => ({translate: (key: string, ...params: string[]) => [key, ...params].join('|')})));
jest.mock('@components/Popover', () => {
    function MockPopover({
        anchorPosition,
        isVisible,
        children,
    }: {
        anchorPosition: PopoverAnchorPosition;
        isVisible: boolean;
        children: ReactElement<{onLayout?: (event: LayoutChangeEvent) => void}>;
    }) {
        mockPopoverAnchorPosition = anchorPosition;
        mockPopoverIsVisible = isVisible;
        mockMeasurePopover = children.props.onLayout;
        return children;
    }
    return MockPopover;
});

function measureLayout(height: number) {
    if (!mockMeasurePopover) {
        throw new Error('Expected PopoverWithMeasuredContentBase onLayout handler to be captured');
    }
    const onLayout = mockMeasurePopover;
    act(() => {
        onLayout(
            createMock<LayoutChangeEvent>({
                nativeEvent: {
                    layout: {
                        x: 0,
                        y: 0,
                        width: CONST.POPOVER_DATE_WIDTH,
                        height,
                    },
                },
            }),
        );
    });
}

describe('DatePicker popover positioning', () => {
    let measureInWindowSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.useFakeTimers();
        mockWindowHeight = 600;
        mockAnchorY = 480;
        mockPopoverAnchorPosition = undefined;
        mockPopoverIsVisible = undefined;
        mockMeasurePopover = undefined;
        measureInWindowSpy = jest.spyOn(getViewPrototype(), 'measureInWindow').mockImplementation((callback) => {
            callback(ANCHOR_X, mockAnchorY, ANCHOR_WIDTH, ANCHOR_HEIGHT);
        });
    });

    afterEach(() => {
        measureInWindowSpy.mockRestore();
        jest.useRealTimers();
    });

    it('keeps the calendar anchored above the date field when switching from a 5-row month to a 6-row month', () => {
        // Given a date field near the bottom of a 600px window showing June 2026 (5 week rows)
        render(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-06-15"
                shouldDeferShowUntilPositioned
            />,
        );

        // When closed, the calendar should not be mounted off-screen for measurement
        expect(screen.queryByTestId('currentMonthText')).toBeNull();

        // When the user opens the calendar and it measures as 5 rows tall
        fireEvent.press(screen.getByLabelText('Date'));
        expect(mockPopoverIsVisible).toBe(true);
        measureLayout(FIVE_ROW_HEIGHT);

        // Then it anchors by `bottom` above the date field with an 8px gap instead of pinning `top`
        const expectedBottom = mockWindowHeight - (mockAnchorY - PADDING);
        expect(mockPopoverAnchorPosition?.bottom).toBe(expectedBottom);
        expect(mockPopoverAnchorPosition?.top).toBeUndefined();

        // When the user switches to August 2026 (6 week rows) and it re-measures taller
        fireEvent.press(screen.getByTestId('next-month-arrow'));
        fireEvent.press(screen.getByTestId('next-month-arrow'));
        measureLayout(SIX_ROW_HEIGHT);

        // Then the bottom edge stays pinned at `mockAnchorY - PADDING` so the extra row grows upward and never covers the field
        expect(mockPopoverAnchorPosition?.bottom).toBe(expectedBottom);
        expect(mockPopoverAnchorPosition?.top).toBeUndefined();
        const calendarBottomEdge = mockWindowHeight - (mockPopoverAnchorPosition?.bottom ?? 0);
        expect(calendarBottomEdge).toBeLessThanOrEqual(mockAnchorY - PADDING);
        expect(calendarBottomEdge - SIX_ROW_HEIGHT).toBeGreaterThanOrEqual(PADDING);
    });

    it('opens above when space below fits stale POPOVER_DATE_MAX_HEIGHT but not a real 6-row calendar plus field height', () => {
        // Given an 840px window with the field at y=450 (height=52):
        // stale y + 366 + 8 = 824 <= 840 would open below, but actual space below is only 840 - 510 - 8 = 322 < 387
        mockWindowHeight = 840;
        mockAnchorY = 450;
        render(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-08-15"
                shouldDeferShowUntilPositioned
            />,
        );

        fireEvent.press(screen.getByLabelText('Date'));
        measureLayout(SIX_ROW_HEIGHT);

        // Then it opens above so the 6th week row is neither clipped off-screen nor overlapping the field
        const expectedBottom = mockWindowHeight - (mockAnchorY - PADDING);
        expect(mockPopoverAnchorPosition?.bottom).toBe(expectedBottom);
        expect(mockPopoverAnchorPosition?.top).toBeUndefined();
        expect(mockWindowHeight - expectedBottom - SIX_ROW_HEIGHT).toBeGreaterThanOrEqual(PADDING);
    });

    it('opens below and clamps within windowMargin when neither side fits 6 rows and below has more room', () => {
        // Given a 600px window with the field at y=200 (height=52): spaceBelow=340, spaceAbove=184
        mockWindowHeight = 600;
        mockAnchorY = 200;
        render(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-08-15"
                shouldDeferShowUntilPositioned
            />,
        );

        fireEvent.press(screen.getByLabelText('Date'));
        measureLayout(SIX_ROW_HEIGHT);

        // Then it opens below (not above into the shorter space) and clamps the 6th row inside the 8px bottom margin
        expect(mockPopoverAnchorPosition?.bottom).toBeUndefined();
        expect(mockPopoverAnchorPosition?.top).toBe(mockWindowHeight - SIX_ROW_HEIGHT - PADDING);
        expect((mockPopoverAnchorPosition?.top ?? 0) + SIX_ROW_HEIGHT).toBeLessThanOrEqual(mockWindowHeight - PADDING);
    });

    it('re-evaluates placement cleanly when the window expands from minimized to full height while open on a 6-row month', () => {
        // Given a calendar opened above near the bottom of a short 500px window on a 6-row month
        mockWindowHeight = 500;
        mockAnchorY = 420;
        const {rerender} = render(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-08-15"
                shouldDeferShowUntilPositioned
            />,
        );
        fireEvent.press(screen.getByLabelText('Date'));
        measureLayout(SIX_ROW_HEIGHT);
        expect(mockPopoverAnchorPosition?.bottom).toBe(500 - (420 - PADDING));

        // When the window expands to 840px (still not enough room below for 52 + 8 + 387 + 8 = 455)
        mockWindowHeight = 840;
        rerender(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-08-15"
                shouldDeferShowUntilPositioned
            />,
        );
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.RESIZE_DEBOUNCE_TIME);
        });
        expect(mockPopoverAnchorPosition?.bottom).toBe(840 - (420 - PADDING));
        expect(mockPopoverAnchorPosition?.top).toBeUndefined();

        // When the window expands further to 960px (spaceBelow = 472 >= 387), it flips below with all 6 rows inside the window
        mockWindowHeight = 960;
        rerender(
            <DatePicker
                inputID="date"
                label="Date"
                value="2026-08-15"
                shouldDeferShowUntilPositioned
            />,
        );
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.RESIZE_DEBOUNCE_TIME);
        });
        expect(mockPopoverAnchorPosition?.bottom).toBeUndefined();
        expect(mockPopoverAnchorPosition?.top).toBe(420 + ANCHOR_HEIGHT + PADDING);
        expect((mockPopoverAnchorPosition?.top ?? 0) + SIX_ROW_HEIGHT).toBeLessThanOrEqual(960 - PADDING);
    });
});
