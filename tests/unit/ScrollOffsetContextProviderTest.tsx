import {act, renderHook} from '@testing-library/react-native';

import ScrollOffsetContextProvider, {ScrollOffsetContext} from '@components/ScrollOffsetContextProvider';

import type {PlatformStackRouteProp} from '@libs/Navigation/PlatformStackNavigation/types';
import type {State} from '@libs/Navigation/types';

import SCREENS from '@src/SCREENS';

import type {ParamListBase} from '@react-navigation/native';
import type {ReactNode} from 'react';

import React, {useContext} from 'react';

jest.mock('@hooks/useOnyx', () => () => [undefined]);

function makeSearchRoute(query: string): PlatformStackRouteProp<ParamListBase> {
    return {
        key: 'search-root-key',
        name: SCREENS.SEARCH.ROOT,
        params: {q: query},
    };
}

function makeInboxRoute(): PlatformStackRouteProp<ParamListBase> {
    return {
        key: 'inbox-key',
        name: SCREENS.INBOX,
        params: {policyID: '123'},
    };
}

function makeState(route: PlatformStackRouteProp<ParamListBase>): State {
    return {
        key: 'root-state',
        index: 0,
        routeNames: [route.name],
        routes: [route],
        stale: false,
        type: 'stack',
    };
}

function makeRhpState(name: typeof SCREENS.RIGHT_MODAL.SEARCH_MONEY_REQUEST_REPORT | typeof SCREENS.RIGHT_MODAL.SEARCH_REPORT | typeof SCREENS.RIGHT_MODAL.EXPENSE_REPORT): State {
    return {
        key: 'root-state',
        index: 0,
        routeNames: [name],
        routes: [{key: 'rhp-key', name}],
        stale: false,
        type: 'stack',
    };
}

const EXPENSES_ROUTE = makeSearchRoute('type:expense sortBy:date sortDirection:desc');
const REPORTS_ROUTE = makeSearchRoute('type:expense-report sortBy:date sortDirection:desc');
const INBOX_ROUTE = makeInboxRoute();

function wrapper({children}: {children: ReactNode}) {
    return <ScrollOffsetContextProvider>{children}</ScrollOffsetContextProvider>;
}

describe('ScrollOffsetContextProvider', () => {
    it('ignores late scroll offset writes from an outgoing Search tab after switching to another Search tab', () => {
        const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

        // Given the user is on Expenses and scrolls down
        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 1200);
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBe(1200);

        // When the user switches to Reports and a late fling scroll callback from Expenses runs afterward
        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(REPORTS_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 1500);
        });

        // Then returning to Expenses does not restore the stale offset
        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBeUndefined();
    });

    it('ignores late scroll offset writes from Search after navigating to a non-Search tab', () => {
        const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 900);
        });

        // When the user leaves Search for Inbox while the Search list is still flinging
        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(INBOX_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 1100);
        });

        // Then returning to Expenses starts at the top with no resurrected offset
        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBeUndefined();
    });

    it.each([SCREENS.RIGHT_MODAL.SEARCH_MONEY_REQUEST_REPORT, SCREENS.RIGHT_MODAL.SEARCH_REPORT, SCREENS.RIGHT_MODAL.EXPENSE_REPORT])(
        'preserves the active Search scroll offset while %s is open',
        (rhpName) => {
            const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

            act(() => {
                result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
                result.current.saveScrollOffset(EXPENSES_ROUTE, 1200);
            });

            act(() => {
                result.current.cleanStaleScrollOffsets(makeRhpState(rhpName));
                result.current.saveScrollOffset(EXPENSES_ROUTE, 1250);
            });

            expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBe(1250);
        },
    );

    it('allows saving Search scroll offsets before the first navigation state change and across an initial report RHP', () => {
        const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

        act(() => {
            result.current.saveScrollOffset(EXPENSES_ROUTE, 600);
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBe(600);

        act(() => {
            result.current.cleanStaleScrollOffsets(makeRhpState(SCREENS.RIGHT_MODAL.SEARCH_MONEY_REQUEST_REPORT));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 650);
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBe(650);
    });

    it('resumes saving Search scroll offsets after a rapid A -> B -> A switch', () => {
        const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 800);
            result.current.cleanStaleScrollOffsets(makeState(REPORTS_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 850);
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBeUndefined();

        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(EXPENSES_ROUTE));
            result.current.saveScrollOffset(EXPENSES_ROUTE, 900);
        });
        expect(result.current.getScrollOffset(EXPENSES_ROUTE)).toBe(900);
    });

    it('does not block non-Search scroll offset saves while on Search', () => {
        const {result} = renderHook(() => useContext(ScrollOffsetContext), {wrapper});

        act(() => {
            result.current.cleanStaleScrollOffsets(makeState(REPORTS_ROUTE));
            result.current.saveScrollOffset(INBOX_ROUTE, 400);
        });
        expect(result.current.getScrollOffset(INBOX_ROUTE)).toBe(400);
    });
});
