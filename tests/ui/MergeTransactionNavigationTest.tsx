import {act, fireEvent, render, screen} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import OnyxListItemProvider from '@components/OnyxListItemProvider';

import Navigation from '@libs/Navigation/Navigation';
import navigationRef from '@libs/Navigation/navigationRef';
import createPlatformStackNavigator from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigator';
import type {MergeTransactionNavigatorParamList} from '@libs/Navigation/types';

import DynamicConfirmationPage from '@pages/TransactionMerge/DynamicConfirmationPage';
import DynamicDetailsReviewPage from '@pages/TransactionMerge/DynamicDetailsReviewPage';
import DynamicReceiptReviewPage from '@pages/TransactionMerge/DynamicReceiptReviewPage';

import CONST from '@src/CONST';
import NAVIGATORS from '@src/NAVIGATORS';
import ONYXKEYS from '@src/ONYXKEYS';
import ROUTES from '@src/ROUTES';
import SCREENS from '@src/SCREENS';
import type {MergeTransaction, Policy, Report, ReportAction, Transaction} from '@src/types/onyx';

import {NavigationContainer} from '@react-navigation/native';
import React from 'react';
import Onyx from 'react-native-onyx';

import createRandomPolicy from '../utils/collections/policies';
import createRandomReportAction from '../utils/collections/reportActions';
import {createExpenseReport} from '../utils/collections/reports';
import createRandomTransaction from '../utils/collections/transaction';
import createMock from '../utils/createMock';
import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

jest.mock('@libs/Navigation/Navigation', () => {
    const actualNavigation = jest.requireActual<{default: Record<string, unknown>}>('@libs/Navigation/Navigation');
    return {
        __esModule: true,
        default: {
            ...actualNavigation.default,
            navigate: jest.fn(),
            dismissModal: jest.fn(),
            dismissModalWithReport: jest.fn(),
            dismissToSuperWideRHP: jest.fn(),
            dismissToPreviousRHP: jest.fn(),
            getTopmostSearchReportID: jest.fn(),
            getTopmostSuperWideRHPReportID: jest.fn(),
            setNavigationActionToMicrotaskQueue: jest.fn((callback: () => void) => callback()),
        },
    };
});

const Stack = createPlatformStackNavigator<MergeTransactionNavigatorParamList>();

TestHelper.setupGlobalFetchMock();

const POLICY_ID = 'policy1';
const PARENT_REPORT_ID = '1000';
const SOURCE_REPORT_ID = '2000';
const THREAD_A_REPORT_ID = '3000';
const TX_A_ID = 'txA';
const TX_B_ID = 'txB';
const TX_C_ID = 'txC';
const IOU_ACTION_A_ID = 'actionA';

const policy: Policy = {...createRandomPolicy(1, CONST.POLICY.TYPE.TEAM), id: POLICY_ID};

function buildReport(reportID: string): Report {
    return {
        ...createExpenseReport(Number(reportID)),
        reportID,
        policyID: POLICY_ID,
        stateNum: CONST.REPORT.STATE_NUM.OPEN,
        statusNum: CONST.REPORT.STATUS_NUM.OPEN,
    };
}

function buildExpense(transactionID: string, reportID: string, merchant: string, amount: number): Transaction {
    return {
        ...createRandomTransaction(1),
        transactionID,
        reportID,
        merchant,
        modifiedMerchant: merchant,
        amount,
        modifiedAmount: amount,
        currency: CONST.CURRENCY.USD,
        created: '2026-12-21',
        modifiedCreated: '2026-12-21',
    };
}

function buildIOUAction(reportActionID: string, reportID: string, transactionID: string, childReportID?: string): ReportAction {
    return {
        ...createRandomReportAction(1),
        reportActionID,
        actionName: CONST.REPORT.ACTIONS.TYPE.IOU,
        reportID,
        childReportID,
        originalMessage: {
            IOUTransactionID: transactionID,
            IOUReportID: reportID,
            type: CONST.IOU.REPORT_ACTION_TYPE.CREATE,
            amount: -1000,
            currency: CONST.CURRENCY.USD,
        },
    };
}

type MockRootState = ReturnType<typeof navigationRef.getRootState>;

function buildRootState(isSearchTab: boolean, mergeRoutes: Array<{name: string; params: Record<string, unknown>}>): MockRootState {
    const activeTabRoute = isSearchTab
        ? {
              name: NAVIGATORS.SEARCH_FULLSCREEN_NAVIGATOR,
              state: {
                  index: 0,
                  routes: [{name: SCREENS.SEARCH.ROOT}],
              },
          }
        : {
              name: NAVIGATORS.REPORTS_SPLIT_NAVIGATOR,
              state: {
                  index: 1,
                  routes: [{name: SCREENS.INBOX}, {name: SCREENS.REPORT, params: {reportID: PARENT_REPORT_ID}}],
              },
          };

    return createMock<MockRootState>({
        index: 1,
        routes: [
            {
                name: NAVIGATORS.TAB_NAVIGATOR,
                state: {
                    index: 0,
                    routes: [activeTabRoute],
                },
            },
            {
                name: NAVIGATORS.RIGHT_MODAL_NAVIGATOR,
                state: {
                    index: 1,
                    routes: [
                        {
                            name: SCREENS.RIGHT_MODAL.SEARCH_REPORT,
                            params: {reportID: THREAD_A_REPORT_ID, backTo: `r/${PARENT_REPORT_ID}`},
                        },
                        {
                            name: SCREENS.RIGHT_MODAL.MERGE_TRANSACTION,
                            state: {
                                index: mergeRoutes.length - 1,
                                routes: mergeRoutes,
                            },
                        },
                    ],
                },
            },
        ],
    });
}

describe('MergeTransaction post-merge and step navigation', () => {
    const mockNavigate = jest.mocked(Navigation.navigate);
    const mockDismissModal = jest.mocked(Navigation.dismissModal);
    const mockDismissModalWithReport = jest.mocked(Navigation.dismissModalWithReport);
    const mockDismissToSuperWideRHP = jest.mocked(Navigation.dismissToSuperWideRHP);
    const mockDismissToPreviousRHP = jest.mocked(Navigation.dismissToPreviousRHP);
    const mockGetTopmostSearchReportID = jest.mocked(Navigation.getTopmostSearchReportID);
    const mockGetTopmostSuperWideRHPReportID = jest.mocked(Navigation.getTopmostSuperWideRHPReportID);

    let rootStateSpy: jest.SpyInstance;
    let isReadySpy: jest.SpyInstance;

    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        jest.clearAllMocks();
        isReadySpy = jest.spyOn(navigationRef, 'isReady').mockReturnValue(true);
        rootStateSpy = jest.spyOn(navigationRef, 'getRootState').mockReturnValue(buildRootState(false, []));
        mockGetTopmostSearchReportID.mockReturnValue(THREAD_A_REPORT_ID);
        mockGetTopmostSuperWideRHPReportID.mockReturnValue(undefined);

        await act(async () => {
            await Onyx.clear();
            await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${POLICY_ID}`, policy);
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT}${PARENT_REPORT_ID}`, buildReport(PARENT_REPORT_ID));
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT}${THREAD_A_REPORT_ID}`, {
                ...buildReport(THREAD_A_REPORT_ID),
                parentReportID: PARENT_REPORT_ID,
                parentReportActionID: IOU_ACTION_A_ID,
            });
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${PARENT_REPORT_ID}`, {
                [IOU_ACTION_A_ID]: buildIOUAction(IOU_ACTION_A_ID, PARENT_REPORT_ID, TX_A_ID, THREAD_A_REPORT_ID),
                actionB: buildIOUAction('actionB', PARENT_REPORT_ID, TX_B_ID),
            });
            const txA = buildExpense(TX_A_ID, PARENT_REPORT_ID, 'Merchant A', -1000);
            const txB = {...txA, transactionID: TX_B_ID, merchant: 'Merchant B', modifiedMerchant: 'Merchant B'};
            await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_A_ID}`, txA);
            await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_B_ID}`, txB);
            await Onyx.set(ONYXKEYS.DERIVED.REPORT_TRANSACTIONS_AND_VIOLATIONS, {
                [PARENT_REPORT_ID]: {
                    transactions: {
                        [`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_A_ID}`]: txA,
                        [`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_B_ID}`]: txB,
                    },
                    violations: {},
                },
            });
        });
        await waitForBatchedUpdatesWithAct();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    const seedMergeTransaction = async (reportID: string, sourceTransactionID = TX_B_ID, extra: Partial<MergeTransaction> = {}) => {
        await act(async () => {
            await Onyx.set(`${ONYXKEYS.COLLECTION.MERGE_TRANSACTION}${TX_A_ID}`, {
                targetTransactionID: TX_A_ID,
                sourceTransactionID,
                reportID,
                amount: 1000,
                currency: CONST.CURRENCY.USD,
                merchant: 'Merchant A',
                created: '2026-12-21',
                ...extra,
            });
        });
        await waitForBatchedUpdatesWithAct();
    };

    const renderConfirmation = async (isOnSearch: boolean | undefined) => {
        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
                <NavigationContainer>
                    <Stack.Navigator>
                        <Stack.Screen
                            name={SCREENS.MERGE_TRANSACTION.DYNAMIC_CONFIRMATION_PAGE}
                            component={DynamicConfirmationPage}
                            initialParams={{transactionID: TX_A_ID, isOnSearch}}
                        />
                    </Stack.Navigator>
                </NavigationContainer>
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();
    };

    it('stays in Inbox and dismisses to the report when confirming a 2-to-1 merge with stale isOnSearch=true', async () => {
        // Given a 2-expense report in Inbox whose confirmation route carries a leaked isOnSearch=true param
        await seedMergeTransaction(PARENT_REPORT_ID);
        rootStateSpy.mockReturnValue(
            buildRootState(false, [
                {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_LIST_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true'}},
                {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_DETAILS_PAGE, params: {transactionID: TX_A_ID}},
                {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_CONFIRMATION_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true'}},
            ]),
        );
        await renderConfirmation(true);

        // When the user taps Merge expenses
        fireEvent.press(screen.getByText(TestHelper.translateLocal('transactionMerge.confirmationPage.confirmButton')));
        await waitForBatchedUpdatesWithAct();

        // Then it dismisses back to the report in Inbox instead of jumping to Spend via SEARCH_REPORT
        expect(mockDismissToSuperWideRHP).toHaveBeenCalledTimes(1);
        expect(mockDismissModal).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('stays in Inbox and opens the destination report when moving across reports with stale isOnSearch=true', async () => {
        // Given expense A is the only expense on its report and the user picks expense B's report as the destination
        await act(async () => {
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT}${SOURCE_REPORT_ID}`, buildReport(SOURCE_REPORT_ID));
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${PARENT_REPORT_ID}`, {
                [IOU_ACTION_A_ID]: buildIOUAction(IOU_ACTION_A_ID, PARENT_REPORT_ID, TX_A_ID, THREAD_A_REPORT_ID),
            });
            const txA = buildExpense(TX_A_ID, PARENT_REPORT_ID, 'Merchant A', -1000);
            const txB = {...txA, transactionID: TX_B_ID, reportID: SOURCE_REPORT_ID, merchant: 'Merchant B', modifiedMerchant: 'Merchant B'};
            await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_B_ID}`, txB);
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${SOURCE_REPORT_ID}`, {
                actionB: buildIOUAction('actionB', SOURCE_REPORT_ID, TX_B_ID),
            });
            await Onyx.set(ONYXKEYS.DERIVED.REPORT_TRANSACTIONS_AND_VIOLATIONS, {
                [PARENT_REPORT_ID]: {
                    transactions: {[`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_A_ID}`]: txA},
                    violations: {},
                },
                [SOURCE_REPORT_ID]: {
                    transactions: {[`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_B_ID}`]: txB},
                    violations: {},
                },
            });
        });
        await seedMergeTransaction(SOURCE_REPORT_ID);
        rootStateSpy.mockReturnValue(buildRootState(false, [{name: SCREENS.MERGE_TRANSACTION.DYNAMIC_CONFIRMATION_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true'}}]));
        await renderConfirmation(true);

        // When the user taps Merge expenses
        fireEvent.press(screen.getByText(TestHelper.translateLocal('transactionMerge.confirmationPage.confirmButton')));
        await waitForBatchedUpdatesWithAct();

        // Then it dismisses the modal to the surviving Inbox report and replaces the deleted single-expense report
        expect(mockDismissModalWithReport).toHaveBeenCalledWith({reportID: SOURCE_REPORT_ID}, undefined, {forceReplace: true});
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('keeps Search 2-to-1 merge reopening the thread in Search when Spend is topmost', async () => {
        // Given a 2-expense report merged from the Spend tab
        await seedMergeTransaction(PARENT_REPORT_ID);
        rootStateSpy.mockReturnValue(buildRootState(true, [{name: SCREENS.MERGE_TRANSACTION.DYNAMIC_CONFIRMATION_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true'}}]));
        await renderConfirmation(true);

        // When the user taps Merge expenses
        fireEvent.press(screen.getByText(TestHelper.translateLocal('transactionMerge.confirmationPage.confirmButton')));
        await waitForBatchedUpdatesWithAct();

        // Then it keeps the existing Search dismissal + SEARCH_REPORT reopen flow
        expect(mockDismissModal).toHaveBeenCalledTimes(1);
        expect(mockNavigate).toHaveBeenCalledWith(ROUTES.SEARCH_REPORT.getRoute({reportID: THREAD_A_REPORT_ID}));
    });

    it('keeps Search 3-to-2 merge dismissing to the previous RHP when Spend is topmost', async () => {
        // Given a 3-expense report merged from the target's thread on the Spend tab
        await act(async () => {
            const txA = buildExpense(TX_A_ID, PARENT_REPORT_ID, 'Merchant A', -1000);
            const txB = {...txA, transactionID: TX_B_ID, merchant: 'Merchant B', modifiedMerchant: 'Merchant B'};
            const txC = {...txA, transactionID: TX_C_ID, merchant: 'Merchant C', modifiedMerchant: 'Merchant C'};
            await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_C_ID}`, txC);
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${PARENT_REPORT_ID}`, {
                [IOU_ACTION_A_ID]: buildIOUAction(IOU_ACTION_A_ID, PARENT_REPORT_ID, TX_A_ID, THREAD_A_REPORT_ID),
                actionB: buildIOUAction('actionB', PARENT_REPORT_ID, TX_B_ID),
                actionC: buildIOUAction('actionC', PARENT_REPORT_ID, TX_C_ID),
            });
            await Onyx.set(ONYXKEYS.DERIVED.REPORT_TRANSACTIONS_AND_VIOLATIONS, {
                [PARENT_REPORT_ID]: {
                    transactions: {
                        [`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_A_ID}`]: txA,
                        [`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_B_ID}`]: txB,
                        [`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_C_ID}`]: txC,
                    },
                    violations: {},
                },
            });
        });
        await seedMergeTransaction(PARENT_REPORT_ID);
        rootStateSpy.mockReturnValue(buildRootState(true, [{name: SCREENS.MERGE_TRANSACTION.DYNAMIC_CONFIRMATION_PAGE, params: {transactionID: TX_A_ID}}]));
        await renderConfirmation(undefined);

        // When the user taps Merge expenses
        fireEvent.press(screen.getByText(TestHelper.translateLocal('transactionMerge.confirmationPage.confirmButton')));
        await waitForBatchedUpdatesWithAct();

        // Then it reveals the target's existing thread RHP without reopening Search
        expect(mockDismissToPreviousRHP).toHaveBeenCalledTimes(1);
        expect(mockDismissModal).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('strips stacked merge suffixes and stale isOnSearch when continuing from details review', async () => {
        // Given the list page underneath still holds isOnSearch='true' while details review is focused
        await seedMergeTransaction(PARENT_REPORT_ID);
        const stackedState = buildRootState(false, [
            {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_LIST_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true', reportID: THREAD_A_REPORT_ID, backTo: `r/${PARENT_REPORT_ID}`}},
            {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_DETAILS_PAGE, params: {transactionID: TX_A_ID, reportID: THREAD_A_REPORT_ID, backTo: `r/${PARENT_REPORT_ID}`}},
        ]);
        rootStateSpy.mockReturnValue(stackedState);
        isReadySpy.mockReturnValue(true);

        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
                <NavigationContainer ref={navigationRef}>
                    <Stack.Navigator>
                        <Stack.Screen
                            name={SCREENS.MERGE_TRANSACTION.DYNAMIC_DETAILS_PAGE}
                            component={DynamicDetailsReviewPage}
                            initialParams={{transactionID: TX_A_ID}}
                        />
                    </Stack.Navigator>
                </NavigationContainer>
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        // When the user continues to confirmation
        fireEvent.press(screen.getByText(TestHelper.translateLocal('common.continue')));
        await waitForBatchedUpdatesWithAct();

        // Then the confirmation URL has a single merge suffix and does not resurrect isOnSearch=true
        expect(mockNavigate).toHaveBeenCalledWith(`/search/view/${THREAD_A_REPORT_ID}/merge/${TX_A_ID}/confirmation?backTo=r%2F${PARENT_REPORT_ID}`);
    });

    it('strips stacked merge suffixes and stale isOnSearch when continuing from receipt review', async () => {
        // Given both expenses carry receipts and the list page underneath still holds isOnSearch='true'
        await seedMergeTransaction(PARENT_REPORT_ID, TX_B_ID, {
            receipt: {receiptID: 1, source: 'https://example.com/a.jpg', filename: 'a.jpg'},
        });
        const stackedState = buildRootState(false, [
            {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_LIST_PAGE, params: {transactionID: TX_A_ID, isOnSearch: 'true', reportID: THREAD_A_REPORT_ID, backTo: `r/${PARENT_REPORT_ID}`}},
            {name: SCREENS.MERGE_TRANSACTION.DYNAMIC_RECEIPT_PAGE, params: {transactionID: TX_A_ID, reportID: THREAD_A_REPORT_ID, backTo: `r/${PARENT_REPORT_ID}`}},
        ]);
        rootStateSpy.mockReturnValue(stackedState);
        isReadySpy.mockReturnValue(true);

        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
                <NavigationContainer ref={navigationRef}>
                    <Stack.Navigator>
                        <Stack.Screen
                            name={SCREENS.MERGE_TRANSACTION.DYNAMIC_RECEIPT_PAGE}
                            component={DynamicReceiptReviewPage}
                            initialParams={{transactionID: TX_A_ID}}
                        />
                    </Stack.Navigator>
                </NavigationContainer>
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        // When the user continues from receipt review
        fireEvent.press(screen.getByText(TestHelper.translateLocal('common.continue')));
        await waitForBatchedUpdatesWithAct();

        // Then the next merge step URL has a single merge suffix and does not resurrect isOnSearch=true
        expect(mockNavigate).toHaveBeenCalledWith(`/search/view/${THREAD_A_REPORT_ID}/merge/${TX_A_ID}/details?backTo=r%2F${PARENT_REPORT_ID}`);
    });
});
