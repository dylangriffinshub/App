import {act, renderHook} from '@testing-library/react-native';

import useDebouncedAccessibilityAnnouncement from '@hooks/useDebouncedAccessibilityAnnouncement';
import useDebouncedValue from '@hooks/useDebouncedValue';

import CONST from '@src/CONST';

import {AccessibilityInfo} from 'react-native';

// Jest resolves useAccessibilityAnnouncement to its iOS variant, which waits 100ms after activation to sync the a11y tree.
const IOS_A11Y_SYNC_DELAY_MS = 100;

describe('useDebouncedAccessibilityAnnouncement', () => {
    let announceSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.useFakeTimers();
        announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
        announceSpy.mockRestore();
    });

    it('does not schedule a debounce timer or re-render when announcements are disabled', () => {
        // Given a table or search bar mounted with no announcement pending
        let renderCount = 0;
        renderHook(() => {
            renderCount++;
            useDebouncedAccessibilityAnnouncement('', false, '');
        });

        // Then no debounce timer is scheduled on mount
        expect(renderCount).toBe(1);
        expect(jest.getTimerCount()).toBe(0);

        // And advancing past the debounce window triggers neither a re-render nor an announcement
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.ACCESSIBILITY_ANNOUNCEMENT_DEBOUNCE_TIME);
        });

        expect(renderCount).toBe(1);
        expect(announceSpy).not.toHaveBeenCalled();
    });

    it('waits the full debounce delay after announcements become enabled before announcing', () => {
        const {rerender} = renderHook(
            ({message, shouldAnnounce, searchValue}: {message: string; shouldAnnounce: boolean; searchValue: string}) =>
                useDebouncedAccessibilityAnnouncement(message, shouldAnnounce, searchValue),
            {initialProps: {message: '', shouldAnnounce: false, searchValue: ''}},
        );

        expect(jest.getTimerCount()).toBe(0);

        rerender({message: 'No results found matching zzz', shouldAnnounce: true, searchValue: 'zzz'});

        expect(announceSpy).not.toHaveBeenCalled();
        expect(jest.getTimerCount()).toBe(1);

        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.ACCESSIBILITY_ANNOUNCEMENT_DEBOUNCE_TIME - 1);
        });
        expect(announceSpy).not.toHaveBeenCalled();
        expect(jest.getTimerCount()).toBe(1);

        act(() => {
            jest.advanceTimersByTime(1);
        });
        expect(announceSpy).not.toHaveBeenCalled();

        act(() => {
            jest.advanceTimersByTime(IOS_A11Y_SYNC_DELAY_MS);
        });
        expect(announceSpy).toHaveBeenCalledTimes(1);
        expect(announceSpy).toHaveBeenCalledWith('No results found matching zzz');
    });

    it('resets the debounced value when disabled so re-entering the same query still waits the full delay', () => {
        const {rerender} = renderHook(
            ({message, shouldAnnounce, searchValue}: {message: string; shouldAnnounce: boolean; searchValue: string}) =>
                useDebouncedAccessibilityAnnouncement(message, shouldAnnounce, searchValue),
            {initialProps: {message: 'No results found matching zzz', shouldAnnounce: true, searchValue: 'zzz'}},
        );

        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.ACCESSIBILITY_ANNOUNCEMENT_DEBOUNCE_TIME);
        });
        act(() => {
            jest.advanceTimersByTime(IOS_A11Y_SYNC_DELAY_MS);
        });
        expect(announceSpy).toHaveBeenCalledTimes(1);

        // User clears back to matching results, disabling announcements
        rerender({message: '', shouldAnnounce: false, searchValue: 'zz'});
        expect(jest.getTimerCount()).toBe(0);

        // Returning to the same no-results query must wait the full debounce window again
        rerender({message: 'No results found matching zzz', shouldAnnounce: true, searchValue: 'zzz'});
        expect(announceSpy).toHaveBeenCalledTimes(1);

        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.ACCESSIBILITY_ANNOUNCEMENT_DEBOUNCE_TIME - 1);
        });
        expect(announceSpy).toHaveBeenCalledTimes(1);

        act(() => {
            jest.advanceTimersByTime(1);
        });
        expect(announceSpy).toHaveBeenCalledTimes(1);

        act(() => {
            jest.advanceTimersByTime(IOS_A11Y_SYNC_DELAY_MS);
        });
        expect(announceSpy).toHaveBeenCalledTimes(2);
    });
});

describe('useDebouncedValue', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.clearAllTimers();
        jest.useRealTimers();
    });

    it('preserves default enabled debouncing behavior', () => {
        const {result} = renderHook(() => useDebouncedValue('initial', 500));

        expect(result.current).toBeUndefined();
        expect(jest.getTimerCount()).toBe(1);

        act(() => {
            jest.advanceTimersByTime(500);
        });

        expect(result.current).toBe('initial');
    });
});
