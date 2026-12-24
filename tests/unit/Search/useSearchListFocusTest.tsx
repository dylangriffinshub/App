import {act, renderHook} from '@testing-library/react-native';

import useSearchListFocus from '@components/Search/SearchList/BaseSearchList/useSearchListFocus.web';
import type {SearchListItem} from '@components/Search/SearchList/ListItem/types';
import type {ExtendedTargetedEvent} from '@components/SelectionList/ListItem/types';

import useExpenseTableEditMode from '@hooks/useExpenseTableEditMode';

import ONYXKEYS from '@src/ONYXKEYS';

import type {NativeSyntheticEvent} from 'react-native';

import Onyx from 'react-native-onyx';

import waitForBatchedUpdatesWithAct from '../../utils/waitForBatchedUpdatesWithAct';

let mockIsTableEditActive = false;

jest.mock('@hooks/useExpenseTableEditMode', () => ({
    __esModule: true,
    default: jest.fn(() => ({isAvailable: true, isActive: mockIsTableEditActive})),
}));
jest.mock('@components/EditableCell', () => ({
    useEditingCellState: () => ({focusedCellId: undefined, isEditingCell: false}),
}));
jest.mock('@components/Search/SearchContext', () => ({
    useSearchQueryContext: () => ({currentSearchHash: 1}),
}));
jest.mock('@hooks/useActiveElementRole', () => ({
    __esModule: true,
    default: () => undefined,
}));
jest.mock('@hooks/useKeyboardShortcut', () => ({
    __esModule: true,
    default: jest.fn(),
}));
jest.mock('@hooks/useSyncFocus/useSyncFocusImplementation', () => ({
    isSyncFocusInProgress: () => false,
}));
jest.mock('@libs/NavigationFocusReturn', () => ({
    isFocusRestoreInProgress: () => false,
}));
jest.mock('@libs/Browser', () => ({
    isMobileChrome: () => false,
}));
jest.mock('@libs/KeyboardShortcut/KeyDownPressListener', () => ({
    addKeyDownPressListener: jest.fn(),
    removeKeyDownPressListener: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
    ...jest.requireActual<Record<string, unknown>>('@react-navigation/native'),
    useIsFocused: () => true,
}));

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test fixture only needs keyForList
const mockRows = [{keyForList: 'tx_1'}, {keyForList: 'tx_2'}] as unknown as SearchListItem[];

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- minimal synthetic focus event for web focus hook
const mockFocusEvent = {nativeEvent: {}} as unknown as NativeSyntheticEvent<ExtendedTargetedEvent>;

const ROW_1_FOCUS_KEY = `${ONYXKEYS.COLLECTION.RAM_ONLY_SEARCH_ROW_FOCUS}tx_1` as const;

function renderFocusHook(resultsHash = 100) {
    const ref = {current: null};
    return renderHook(
        ({hash}: {hash: number}) =>
            useSearchListFocus({
                data: mockRows,
                resultsHash: hash,
                onSelectRow: jest.fn(),
                ref,
                flattenedItemsLength: mockRows.length,
            }),
        {initialProps: {hash: resultsHash}},
    );
}

describe('useSearchListFocus in table edit mode', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        mockIsTableEditActive = false;
        jest.mocked(useExpenseTableEditMode).mockImplementation(() => ({isAvailable: true, isActive: mockIsTableEditActive}));
        await Onyx.clear();
        await waitForBatchedUpdatesWithAct();
    });

    it('ignores row focus events while table edit mode is active', async () => {
        // Given the expense table is already in edit mode
        mockIsTableEditActive = true;
        const {result} = renderFocusHook();
        await waitForBatchedUpdatesWithAct();

        // When a row or an inline editor inside it fires onFocus
        act(() => {
            result.current.getOnFocus(0)(mockFocusEvent);
        });
        await waitForBatchedUpdatesWithAct();

        // Then the row focus cursor must not be published to Onyx
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBeUndefined();
    });

    it('clears a pre-existing row focus when entering edit mode and does not restore it on exit', async () => {
        // Given a row was focused before entering edit mode
        const {result, rerender} = renderFocusHook(100);
        act(() => {
            result.current.getOnFocus(0)(mockFocusEvent);
        });
        await waitForBatchedUpdatesWithAct();
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBe(true);

        // When the user enters table edit mode
        mockIsTableEditActive = true;
        rerender({hash: 100});
        await waitForBatchedUpdatesWithAct();

        // Then the retained row focus is cleared immediately
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBeUndefined();

        // When the user exits table edit mode
        mockIsTableEditActive = false;
        rerender({hash: 100});
        await waitForBatchedUpdatesWithAct();

        // Then the old focus highlight does not come back
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBeUndefined();
    });

    it('still tracks focus outside table edit mode and clears it when results change', async () => {
        // Given normal navigation mode
        const {result, rerender} = renderFocusHook(100);

        // When a row receives focus
        act(() => {
            result.current.getOnFocus(0)(mockFocusEvent);
        });
        await waitForBatchedUpdatesWithAct();

        // Then Onyx marks that row focused
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBe(true);

        // When the displayed results hash changes
        rerender({hash: 200});
        await waitForBatchedUpdatesWithAct();

        // Then the positional focus cursor clears as before
        expect(await Onyx.get(ROW_1_FOCUS_KEY)).toBeUndefined();
    });
});
