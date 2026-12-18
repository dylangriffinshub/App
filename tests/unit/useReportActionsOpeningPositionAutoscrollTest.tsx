import {act, renderHook} from '@testing-library/react-native';

import useReportActionsScrollBehavior from '@hooks/useReportActionsScrollBehavior';

import type Navigation from '@libs/Navigation/Navigation';

import {ActionListContext} from '@pages/inbox/ActionListContext';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Report, ReportAction} from '@src/types/onyx';

import type {ReactNode} from 'react';

import React from 'react';
import Onyx from 'react-native-onyx';
import {makeMutable} from 'react-native-reanimated';

import {getFakeReportAction} from '../utils/ReportTestUtils';
import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

const REPORT_ID = '42';
const NEWEST_CREATED = '2026-12-14 16:27:35.124';

jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback: FrameRequestCallback) => {
    callback(0);
    return 0;
});

jest.mock('@hooks/useReportScrollManager', () => ({
    __esModule: true,
    default: () => ({
        scrollToBottom: jest.fn(),
        scrollToIndex: jest.fn(),
        scrollToEnd: jest.fn(),
        scrollToOffset: jest.fn(),
    }),
}));

jest.mock('@pages/inbox/report/useReportUnreadMessageScrollTracking', () => ({
    __esModule: true,
    default: () => ({
        isFloatingMessageCounterVisible: false,
        setIsFloatingMessageCounterVisible: jest.fn(),
        isActionBadgeAboveViewport: false,
        setIsActionBadgeAboveViewport: jest.fn(),
        isActionBadgeBelowViewport: false,
        setIsActionBadgeBelowViewport: jest.fn(),
        trackVerticalScrolling: jest.fn(),
        onViewableItemsChanged: jest.fn(),
    }),
}));

jest.mock('@pages/inbox/report/useReportActionsNewActionLiveTail', () => ({
    __esModule: true,
    default: () => ({
        flushPendingScrollToBottom: jest.fn(),
        openReportAtLiveTail: jest.fn(),
    }),
}));

jest.mock('@hooks/useScrollToEndOnNewMessageReceived', () => ({
    __esModule: true,
    default: jest.fn(),
}));

jest.mock('@libs/Navigation/TransitionTracker', () => ({
    __esModule: true,
    default: {
        runAfterTransitions: jest.fn(() => ({cancel: jest.fn()})),
    },
}));

jest.mock('@libs/Navigation/Navigation', () => ({
    __esModule: true,
    default: {
        navigate: jest.fn(),
        setParams: jest.fn(),
        getReportRHPActiveRoute: () => undefined,
    },
}));

jest.mock('@react-navigation/native', () => {
    const actualNav = jest.requireActual<typeof Navigation>('@react-navigation/native');
    return {
        ...actualNav,
        useRoute: () => ({params: {}}),
    };
});

let mockIsTransactionThread = false;
jest.mock('@libs/ReportActionsUtils', () => ({
    __esModule: true,
    isTransactionThread: () => mockIsTransactionThread,
    isSentMoneyReportAction: () => false,
    isReportPreviewAction: () => false,
    isCreatedAction: (reportAction?: ReportAction) => reportAction?.actionName === jest.requireActual<{default: typeof CONST}>('@src/CONST').default.REPORT.ACTIONS.TYPE.CREATED,
    getVisibleReportActionErrors: (reportAction?: ReportAction) => reportAction?.errors ?? {},
}));

jest.mock('@libs/ReportUtils', () => ({
    __esModule: true,
    isMoneyRequestReport: () => false,
    isThread: (report?: Report) => !!(report?.parentReportID && report?.parentReportActionID),
    getReportLastVisibleActionCreated: () => NEWEST_CREATED,
    isInvoiceReport: () => false,
}));

const mockScrollOffsetRef = {current: 0};

function makeAction(reportActionID: string): ReportAction {
    return getFakeReportAction(Number(reportActionID), {
        reportActionID,
        actionName: CONST.REPORT.ACTIONS.TYPE.ADD_COMMENT,
        created: NEWEST_CREATED,
    });
}

function buildActionListContextValue() {
    return {
        scrollOffsetRef: mockScrollOffsetRef,
        scrollMetricsSV: makeMutable({offset: 0, distanceToOldestEnd: 0, distanceToNewestEnd: 0, viewportHeight: 0}),
        syncScrollSharedValues: () => {},
        collapsedHeaderHeightSV: makeMutable(0),
        getScrollOffset: () => mockScrollOffsetRef.current,
        registerListRef: () => {},
        getListRef: () => null,
    };
}

function wrapper({children}: {children: ReactNode}) {
    return <ActionListContext.Provider value={buildActionListContextValue()}>{children}</ActionListContext.Provider>;
}

function buildParams() {
    return {
        reportID: REPORT_ID,
        transactionThreadReport: undefined,
        sortedVisibleReportActions: [makeAction('1')],
        renderedVisibleReportActions: [makeAction('1')],
        keyExtractor: (item: ReportAction) => item.reportActionID,
        hasScrolledOverThreshold: false,
        markNewestActionAsRead: jest.fn(),
        completeSkippedMarkAsRead: jest.fn(),
        unreadMarkerReportActionID: null,
        unreadMarkerReportActionIndex: -1,
        hasNewerActions: false,
        draftAutoScrollKey: '',
        actionBadgeTargetIndex: -1,
        sortedAllReportActionsForPagination: [],
        treatAsNoPaginationAnchor: false,
        setTreatAsNoPaginationAnchor: jest.fn(),
    };
}

describe('useReportActionsOpeningPosition autoscroll release', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        jest.clearAllMocks();
        await Onyx.clear();
        await waitForBatchedUpdates();
        mockIsTransactionThread = false;
    });

    it('omits autoscrollToBottomThreshold after onLoad so viewport resizes cannot jump an expense view back to top', async () => {
        mockIsTransactionThread = true;
        await Onyx.merge(`${ONYXKEYS.COLLECTION.RAM_ONLY_REPORT_LOADING_STATE}${REPORT_ID}`, {
            isLoadingInitialReportActions: false,
            hasOnceLoadedReportActions: true,
        });

        const {result} = renderHook(() => useReportActionsScrollBehavior(buildParams()), {wrapper});
        await waitForBatchedUpdatesWithAct();

        expect(result.current.maintainVisibleContentPosition.autoscrollToBottomThreshold).toBe(CONST.REPORT.ACTIONS.ACTION_VISIBLE_THRESHOLD);

        act(() => {
            result.current.onLoad();
        });

        expect(result.current.maintainVisibleContentPosition.autoscrollToBottomThreshold).toBeUndefined();
    });

    it('keeps autoscrollToBottomThreshold undefined and MVCP disabled for a regular chat report', async () => {
        const {result} = renderHook(() => useReportActionsScrollBehavior(buildParams()), {wrapper});
        await waitForBatchedUpdatesWithAct();

        expect(result.current.maintainVisibleContentPosition.disabled).toBe(true);
        expect(result.current.maintainVisibleContentPosition.autoscrollToBottomThreshold).toBeUndefined();
    });
});
