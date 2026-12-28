import {act, render, renderHook} from '@testing-library/react-native';

import type {ComposerRef, TextSelection} from '@components/Composer/types';
import PlaceholderIcon from '@components/Icon/PlaceholderIcon';
import type Mention from '@components/MentionSuggestions/types';
import {usePersonalDetails} from '@components/OnyxListItemProvider';

import useArrowKeyFocusManager from '@hooks/useArrowKeyFocusManager';
import {useCurrentReportIDState} from '@hooks/useCurrentReportID';
import useCurrentUserPersonalDetails from '@hooks/useCurrentUserPersonalDetails';
import {useMemoizedLazyExpensifyIcons} from '@hooks/useLazyAsset';
import useLocalize from '@hooks/useLocalize';
import usePolicy from '@hooks/usePolicy';

import type {SuggestionsRef} from '@pages/inbox/report/ReportActionCompose/ComposerContext';
import SuggestionMention from '@pages/inbox/report/ReportActionCompose/SuggestionMention';
import useComposerSuggestions from '@pages/inbox/report/ReportActionCompose/useComposerSuggestions';

import CONST from '@src/CONST';
import type {PersonalDetailsList} from '@src/types/onyx';
import type {TextInputScrollEvent} from '@src/types/utils/ReactNativeCompat';

import React from 'react';
import Onyx from 'react-native-onyx';

import createMock from '../utils/createMock';

type MentionSuggestionsProps = {
    mentions: Mention[];
    prefix: string;
    onSelect: (index: number) => void;
};

const mockMentionSuggestionsSpy = jest.fn<void, [MentionSuggestionsProps]>();
const mockSetHighlightedMentionIndex = jest.fn<void, [number]>();
const mockIcons = createMock<ReturnType<typeof useMemoizedLazyExpensifyIcons>>({Megaphone: PlaceholderIcon, FallbackAvatar: PlaceholderIcon});
const mockTranslate: ReturnType<typeof useLocalize>['translate'] = (key, ...parameters) => {
    for (const parameter of parameters) {
        if (parameter) {
            return String(key);
        }
    }
    return String(key);
};
const mockLocalize: ReturnType<typeof useLocalize> = {
    translate: mockTranslate,
    numberFormat: () => '',
    getLocalDateFromDatetime: () => new Date(),
    datetimeToRelative: () => '',
    datetimeToCalendarTime: () => '',
    formatPhoneNumber: (value: string) => value,
    toLocaleDigit: () => '',
    toLocaleOrdinal: () => '',
    toLocaleOrdinalWithWords: () => '',
    fromLocaleDigit: () => '',
    localeCompare: (first: string, second: string) => first.localeCompare(second),
    formatTravelDate: () => '',
    preferredLocale: CONST.LOCALES.DEFAULT,
    dateFnsLocale: undefined,
};

let mockPersonalDetails: PersonalDetailsList = {};

jest.mock('@components/MentionSuggestions', () => {
    const ReactLib = jest.requireActual<typeof React>('react');
    const module = {
        default: (props: MentionSuggestionsProps) => {
            mockMentionSuggestionsSpy(props);
            return ReactLib.createElement('mock-mention-suggestions', props);
        },
    };
    Object.defineProperty(module, '__esModule', {value: true});
    return module;
});

jest.mock('@components/OnyxListItemProvider', () => ({
    usePersonalDetails: jest.fn(),
}));
jest.mock('@hooks/useArrowKeyFocusManager', () => jest.fn());
jest.mock('@hooks/useCurrentReportID', () => ({
    useCurrentReportIDState: jest.fn(),
}));
jest.mock('@hooks/useCurrentUserPersonalDetails', () => jest.fn());
jest.mock('@hooks/useLazyAsset', () => ({
    useMemoizedLazyExpensifyIcons: jest.fn(),
}));
jest.mock('@hooks/useLocalize', () => jest.fn());
jest.mock('@hooks/usePolicy', () => jest.fn());
jest.mock('@libs/actions/Report', () => ({
    searchInServer: jest.fn(),
    searchUserInServer: jest.fn(),
}));
jest.mock('react-native-keyboard-controller', () => ({
    useFocusedInputHandler: jest.fn(),
}));

const mockUsePersonalDetails = jest.mocked(usePersonalDetails);
const mockUseArrowKeyFocusManager = jest.mocked(useArrowKeyFocusManager);
const mockUseCurrentReportIDState = jest.mocked(useCurrentReportIDState);
const mockUseCurrentUserPersonalDetails = jest.mocked(useCurrentUserPersonalDetails);
const mockUseMemoizedLazyExpensifyIcons = jest.mocked(useMemoizedLazyExpensifyIcons);
const mockUseLocalize = jest.mocked(useLocalize);
const mockUsePolicy = jest.mocked(usePolicy);

function buildScrollEvent(layoutMeasurement?: {width: number; height: number}, offsetY = 24): TextInputScrollEvent {
    const nativeEvent = {
        contentOffset: {x: 0, y: offsetY},
        ...(layoutMeasurement ? {layoutMeasurement} : {}),
    };
    return createMock<TextInputScrollEvent>({nativeEvent});
}

function buildGroupPersonalDetails(): PersonalDetailsList {
    const details: PersonalDetailsList = {};
    for (let accountID = 2; accountID <= 8; accountID++) {
        details[accountID] = {
            accountID,
            login: `member${accountID}@example.com`,
            firstName: `Member${accountID}`,
            lastName: 'Tester',
        };
    }
    return details;
}

describe('Composer suggestions rotation invariants', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        mockMentionSuggestionsSpy.mockClear();
        mockSetHighlightedMentionIndex.mockClear();
        mockPersonalDetails = buildGroupPersonalDetails();

        mockUsePersonalDetails.mockImplementation(() => mockPersonalDetails);
        mockUseArrowKeyFocusManager.mockReturnValue([0, mockSetHighlightedMentionIndex]);
        mockUseCurrentReportIDState.mockReturnValue({currentReportID: ''});
        mockUseCurrentUserPersonalDetails.mockReturnValue({accountID: 1, login: 'current@example.com'});
        mockUseMemoizedLazyExpensifyIcons.mockImplementation(() => mockIcons);
        mockUseLocalize.mockImplementation(() => createMock<ReturnType<typeof useLocalize>>(mockLocalize));
        mockUsePolicy.mockReturnValue(undefined);
    });

    afterEach(async () => {
        jest.clearAllTimers();
        jest.useRealTimers();
        await act(async () => {
            await Onyx.clear();
        });
    });

    it('restores mention suggestions when composer regains focus after a rotation blur with real useDebounce', () => {
        // Given a multiline draft with >2 lines ending in "@" and the composer focused
        const ref = React.createRef<SuggestionsRef>();
        const value = 'line 1\nline 2\n@';
        const selection: TextSelection = {start: value.length, end: value.length};
        const renderTree = (isComposerFocused: boolean) => (
            <SuggestionMention
                ref={ref}
                value={value}
                selection={selection}
                setSelection={jest.fn()}
                updateComment={jest.fn()}
                isAutoSuggestionPickerLarge
                measureParentContainerAndReportCursor={() => {}}
                isComposerFocused={isComposerFocused}
                isGroupPolicyReport={false}
                policyID="policyID"
            />
        );

        const {rerender} = render(renderTree(true));
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.SUGGESTION_DEBOUNCE_TIME);
        });

        expect(ref.current?.getIsSuggestionsMenuVisible()).toBe(true);
        expect(ref.current?.getSuggestions().length).toBeGreaterThan(6);

        // When a rotation blurs the composer (resetting suggestions) and refocuses it without changing value or selection
        act(() => {
            ref.current?.resetSuggestions();
        });
        rerender(renderTree(false));
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.SUGGESTION_DEBOUNCE_TIME);
        });

        expect(ref.current?.getIsSuggestionsMenuVisible()).toBe(false);
        expect(ref.current?.getSuggestions()).toHaveLength(0);

        rerender(renderTree(true));
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.SUGGESTION_DEBOUNCE_TIME);
        });

        // Then the mention suggestions reappear without needing a cursor move or text change
        expect(ref.current?.getIsSuggestionsMenuVisible()).toBe(true);
        expect(ref.current?.getSuggestions().length).toBeGreaterThan(6);
    });

    it('hides mention suggestions when composer loses focus even without imperative resetSuggestions', () => {
        // Given visible mention suggestions in a focused composer
        const ref = React.createRef<SuggestionsRef>();
        const value = 'line 1\nline 2\n@';
        const selection: TextSelection = {start: value.length, end: value.length};
        const renderTree = (isComposerFocused: boolean) => (
            <SuggestionMention
                ref={ref}
                value={value}
                selection={selection}
                setSelection={jest.fn()}
                updateComment={jest.fn()}
                isAutoSuggestionPickerLarge
                measureParentContainerAndReportCursor={() => {}}
                isComposerFocused={isComposerFocused}
                isGroupPolicyReport={false}
                policyID="policyID"
            />
        );

        const {rerender} = render(renderTree(true));
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.SUGGESTION_DEBOUNCE_TIME);
        });
        expect(ref.current?.getIsSuggestionsMenuVisible()).toBe(true);

        // When focus is lost with unchanged value/selection
        rerender(renderTree(false));
        act(() => {
            jest.advanceTimersByTime(CONST.TIMING.SUGGESTION_DEBOUNCE_TIME);
        });

        // Then suggestions are cleared
        expect(ref.current?.getIsSuggestionsMenuVisible()).toBe(false);
        expect(ref.current?.getSuggestions()).toHaveLength(0);
    });

    it('suppresses the first rotation scroll after layout seeds the baseline and protects Landscape-to-Portrait scrolls', () => {
        const updateShouldShowSuggestionMenuToFalse = jest.fn();
        const suggestionsRef = {current: createMock<SuggestionsRef>({updateShouldShowSuggestionMenuToFalse})};
        const composerRef = {current: null as ComposerRef | null};

        const {result} = renderHook(() =>
            useComposerSuggestions({
                composerRef,
                selection: {start: 15, end: 15},
                measureParentContainer: jest.fn(),
                suggestionsRef,
            }),
        );

        // Seed portrait size on initial layout (before any scroll has fired)
        act(() => {
            result.current.updateInputSize({width: 380, height: 72});
            jest.advanceTimersByTime(1000);
        });

        // Rotating Portrait -> Landscape triggers the very first scroll with landscape dimensions
        act(() => {
            result.current.onSaveScrollAndHideSuggestionMenu(buildScrollEvent({width: 780, height: 48}, 24));
        });
        expect(updateShouldShowSuggestionMenuToFalse).not.toHaveBeenCalled();

        // Wait past the 500ms suppression window, then rotate Landscape -> Portrait
        act(() => {
            jest.advanceTimersByTime(1000);
            result.current.updateInputSize({width: 380, height: 72});
            result.current.onSaveScrollAndHideSuggestionMenu(buildScrollEvent({width: 380, height: 72}, 0));
        });
        expect(updateShouldShowSuggestionMenuToFalse).not.toHaveBeenCalled();
    });

    it('preserves the size baseline when a scroll event omits layoutMeasurement and still dismisses manual scrolls after a resize settles', () => {
        const updateShouldShowSuggestionMenuToFalse = jest.fn();
        const suggestionsRef = {current: createMock<SuggestionsRef>({updateShouldShowSuggestionMenuToFalse})};
        const composerRef = {current: null as ComposerRef | null};

        const {result} = renderHook(() =>
            useComposerSuggestions({
                composerRef,
                selection: {start: 15, end: 15},
                measureParentContainer: jest.fn(),
                suggestionsRef,
            }),
        );

        // Seed portrait baseline, then receive a manual scroll without layoutMeasurement
        act(() => {
            result.current.updateInputSize({width: 380, height: 72});
            result.current.onSaveScrollAndHideSuggestionMenu(buildScrollEvent(undefined, 12));
        });
        expect(updateShouldShowSuggestionMenuToFalse).toHaveBeenCalledTimes(1);
        updateShouldShowSuggestionMenuToFalse.mockClear();

        // A later rotation scroll still sees the preserved portrait baseline and is suppressed
        act(() => {
            result.current.onSaveScrollAndHideSuggestionMenu(buildScrollEvent({width: 780, height: 48}, 24));
        });
        expect(updateShouldShowSuggestionMenuToFalse).not.toHaveBeenCalled();

        // Resize back to portrait without scrolling, wait past 500ms, then perform a genuine manual scroll
        act(() => {
            jest.advanceTimersByTime(1000);
            result.current.updateInputSize({width: 380, height: 72});
            jest.advanceTimersByTime(600);
            result.current.onSaveScrollAndHideSuggestionMenu(buildScrollEvent({width: 380, height: 72}, 10));
        });
        expect(updateShouldShowSuggestionMenuToFalse).toHaveBeenCalledTimes(1);
    });
});
