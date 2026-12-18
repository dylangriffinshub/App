import {renderHook} from '@testing-library/react-native';

import type {OptimisticTrackingState, TrackingMutableState} from '@components/Search/hooks/useStableOptimisticSortedData';
import useStableOptimisticSortedData from '@components/Search/hooks/useStableOptimisticSortedData';
import type {SearchListItem, TransactionMerchantGroupListItemType} from '@components/Search/SearchList/ListItem/types';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Transaction} from '@src/types/onyx';
import type SearchResults from '@src/types/onyx/SearchResults';

import createMock from '../../utils/createMock';

const TX_ID = 'tx-100';
const TX_KEY = `${ONYXKEYS.COLLECTION.TRANSACTION}${TX_ID}` as const;

function makeTrackingState(overrides: Partial<OptimisticTrackingState> = {}, mutableOverrides: Partial<TrackingMutableState> = {}) {
    const mutableRef: React.RefObject<TrackingMutableState> = {
        current: {
            hasPendingWriteOnMount: true,
            optimisticWatchKey: TX_KEY,
            cachedOptimisticItem: null,
            cachedOptimisticItemIndex: 0,
            isCleanedUp: false,
            hasSwappedFromParent: false,
            hasSeenGroupedLoading: false,
            rollbackTimeout: undefined,
            ...mutableOverrides,
        },
    };
    const clearOptimisticTracking = jest.fn(() => {
        mutableRef.current.isCleanedUp = true;
    });
    const setShowPendingExpensePlaceholder = jest.fn();
    const setOptimisticWatchKey = jest.fn();
    const state: OptimisticTrackingState = {
        mutableRef,
        optimisticWatchKey: TX_KEY,
        isOptimisticTrackingCleared: false,
        clearOptimisticTracking,
        setShowPendingExpensePlaceholder,
        setOptimisticWatchKey,
        ...overrides,
    };
    return {state, clearOptimisticTracking, setShowPendingExpensePlaceholder, mutableRef};
}

function makeMerchantGroup(merchant: string, keyForList = 'group_merchant_starbucks'): TransactionMerchantGroupListItemType {
    return {
        groupedBy: CONST.SEARCH.GROUP_BY.MERCHANT,
        merchant,
        formattedMerchant: merchant || 'No merchant',
        count: 1,
        total: -500,
        currency: CONST.CURRENCY.USD,
        transactions: [],
        transactionsQueryJSON: undefined,
        keyForList,
    };
}

function makeSearchResults(isLoading: boolean): SearchResults {
    return createMock<SearchResults>({
        data: {},
        search: {
            hash: 1,
            type: CONST.SEARCH.DATA_TYPES.EXPENSE,
            isLoading,
            hasMoreResults: false,
        },
    });
}

describe('useStableOptimisticSortedData', () => {
    it('clears the pending placeholder immediately when a matching merchant group is present (case-insensitive and empty merchant normalized) without caching the group row', () => {
        const optimisticTransaction = createMock<Transaction>({
            transactionID: TX_ID,
            merchant: CONST.TRANSACTION.PARTIAL_TRANSACTION_MERCHANT,
            modifiedMerchant: '',
            pendingAction: CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD,
        });
        const merchantGroup = makeMerchantGroup('', 'group_merchant_');
        const {state, setShowPendingExpensePlaceholder, clearOptimisticTracking} = makeTrackingState({
            groupBy: CONST.SEARCH.GROUP_BY.MERCHANT,
            optimisticTransaction,
        });

        const {result, rerender} = renderHook(
            ({sortedData, searchResults}: {sortedData: SearchListItem[]; searchResults: SearchResults}) => useStableOptimisticSortedData(sortedData, searchResults, state),
            {initialProps: {sortedData: [merchantGroup] as SearchListItem[], searchResults: makeSearchResults(false)}},
        );

        expect(setShowPendingExpensePlaceholder).toHaveBeenCalledWith(false);
        expect(clearOptimisticTracking).not.toHaveBeenCalled();
        expect(result.current.hasCachedOptimisticItem).toBe(false);

        // When the server replaces the snapshot with a different group key, no stale cached group row is re-injected.
        const serverGroup = makeMerchantGroup('Coffee', 'group_server_1');
        rerender({sortedData: [serverGroup], searchResults: makeSearchResults(false)});
        expect(result.current.stableSortedData).toEqual([serverGroup]);
    });

    it('settles server-only grouped tracking only after isLoading transitions true -> false', () => {
        const optimisticTransaction = createMock<Transaction>({
            transactionID: TX_ID,
            merchant: 'Starbucks',
            pendingAction: CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD,
        });
        const {state, clearOptimisticTracking, mutableRef} = makeTrackingState({
            groupBy: CONST.SEARCH.GROUP_BY.VIOLATION,
            optimisticTransaction,
        });

        const {rerender} = renderHook(({searchResults}: {searchResults: SearchResults}) => useStableOptimisticSortedData([], searchResults, state), {
            initialProps: {searchResults: makeSearchResults(false)},
        });

        // Must not clear prematurely before the post-write refetch starts.
        expect(clearOptimisticTracking).not.toHaveBeenCalled();

        rerender({searchResults: makeSearchResults(true)});
        expect(mutableRef.current.hasSeenGroupedLoading).toBe(true);
        expect(clearOptimisticTracking).not.toHaveBeenCalled();

        rerender({searchResults: makeSearchResults(false)});
        expect(clearOptimisticTracking).toHaveBeenCalledTimes(1);
    });

    it('clears grouped tracking immediately when offline', () => {
        const optimisticTransaction = createMock<Transaction>({
            transactionID: TX_ID,
            merchant: 'Starbucks',
            pendingAction: CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD,
        });
        const {state, clearOptimisticTracking} = makeTrackingState({
            groupBy: CONST.SEARCH.GROUP_BY.VIOLATION,
            optimisticTransaction,
            isOffline: true,
        });

        renderHook(() => useStableOptimisticSortedData([], makeSearchResults(false), state));
        expect(clearOptimisticTracking).toHaveBeenCalledTimes(1);
    });
});
