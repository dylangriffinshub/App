import linkTo from '@libs/Navigation/helpers/linkTo';
import type {RootNavigatorParamList} from '@libs/Navigation/types';

import CONST from '@src/CONST';
import NAVIGATORS from '@src/NAVIGATORS';
import ROUTES from '@src/ROUTES';
import SCREENS from '@src/SCREENS';

import type {NavigationContainerRef, NavigationState} from '@react-navigation/native';

import createMock from '../../utils/createMock';

const PAY_SOMEONE_ROUTE = ROUTES.MONEY_REQUEST_CREATE.getRoute(CONST.IOU.ACTION.CREATE, CONST.IOU.TYPE.PAY, CONST.IOU.OPTIMISTIC_TRANSACTION_ID, String(CONST.DEFAULT_NUMBER_ID));
const SUBMIT_EXPENSE_ROUTE = ROUTES.MONEY_REQUEST_CREATE.getRoute(CONST.IOU.ACTION.CREATE, CONST.IOU.TYPE.SUBMIT, CONST.IOU.OPTIMISTIC_TRANSACTION_ID, String(CONST.DEFAULT_NUMBER_ID));

function buildNavigation(rootState: NavigationState<RootNavigatorParamList>) {
    const dispatch = jest.fn();
    const resetRoot = jest.fn();
    const navigation = createMock<NavigationContainerRef<RootNavigatorParamList>>({
        getRootState: () => rootState,
        dispatch,
        resetRoot,
    });
    return {navigation, dispatch, resetRoot};
}

function buildWalletStatementWithPendingMoneyRequestState(params: Record<string, unknown>): NavigationState<RootNavigatorParamList> {
    return createMock<NavigationState<RootNavigatorParamList>>({
        key: 'root',
        index: 1,
        type: 'stack',
        stale: false,
        routeNames: [NAVIGATORS.TAB_NAVIGATOR, NAVIGATORS.RIGHT_MODAL_NAVIGATOR],
        routes: [
            {key: 'tab', name: NAVIGATORS.TAB_NAVIGATOR},
            {
                key: 'rhp',
                name: NAVIGATORS.RIGHT_MODAL_NAVIGATOR,
                state: {
                    key: 'rhp-state',
                    index: 1,
                    type: 'stack',
                    stale: false,
                    routeNames: [SCREENS.RIGHT_MODAL.WALLET_STATEMENT, SCREENS.RIGHT_MODAL.MONEY_REQUEST],
                    routes: [
                        {
                            key: 'ws',
                            name: SCREENS.RIGHT_MODAL.WALLET_STATEMENT,
                            state: {
                                key: 'ws-state',
                                index: 0,
                                type: 'stack',
                                stale: false,
                                routeNames: [SCREENS.WALLET_STATEMENT_ROOT],
                                routes: [{key: 'ws-root', name: SCREENS.WALLET_STATEMENT_ROOT, params: {yearMonth: '202611'}}],
                            },
                        },
                        {
                            key: 'mr-1',
                            name: SCREENS.RIGHT_MODAL.MONEY_REQUEST,
                            params,
                        },
                    ],
                },
            },
        ],
    });
}

describe('linkTo deduplication for unmounted nested navigators', () => {
    it('skips pushing a duplicate MoneyRequest when the target screen is still in params before mount', () => {
        // Given a freshly pushed MoneyRequest route whose nested stack has not mounted yet
        const pendingState = buildWalletStatementWithPendingMoneyRequestState({
            pop: true,
            initial: true,
            screen: SCREENS.MONEY_REQUEST.CREATE,
            params: {
                action: CONST.IOU.ACTION.CREATE,
                iouType: CONST.IOU.TYPE.PAY,
                transactionID: CONST.IOU.OPTIMISTIC_TRANSACTION_ID,
                reportID: String(CONST.DEFAULT_NUMBER_ID),
            },
            path: `/${PAY_SOMEONE_ROUTE}`,
        });
        const {navigation, dispatch} = buildNavigation(pendingState);

        // When linkTo is called again with the same Pay someone route
        linkTo(navigation, PAY_SOMEONE_ROUTE);

        // Then no duplicate MoneyRequest push is dispatched
        expect(dispatch).not.toHaveBeenCalled();
    });

    it('still navigates when the pending nested screen has different params', () => {
        // Given a pending MoneyRequest for Pay someone whose nested stack has not mounted yet
        const pendingState = buildWalletStatementWithPendingMoneyRequestState({
            screen: SCREENS.MONEY_REQUEST.CREATE,
            params: {
                action: CONST.IOU.ACTION.CREATE,
                iouType: CONST.IOU.TYPE.PAY,
                transactionID: CONST.IOU.OPTIMISTIC_TRANSACTION_ID,
                reportID: String(CONST.DEFAULT_NUMBER_ID),
            },
        });
        const {navigation, dispatch} = buildNavigation(pendingState);

        // When linkTo targets a different iouType
        linkTo(navigation, SUBMIT_EXPENSE_ROUTE);

        // Then navigation proceeds normally
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it('still navigates when the mounted nested stack is focused on a different screen', () => {
        // Given a hydrated MoneyRequest stack showing the participants step instead of the create screen
        const hydratedParticipantsState = createMock<NavigationState<RootNavigatorParamList>>({
            key: 'root',
            index: 1,
            type: 'stack',
            stale: false,
            routeNames: [NAVIGATORS.TAB_NAVIGATOR, NAVIGATORS.RIGHT_MODAL_NAVIGATOR],
            routes: [
                {key: 'tab', name: NAVIGATORS.TAB_NAVIGATOR},
                {
                    key: 'rhp',
                    name: NAVIGATORS.RIGHT_MODAL_NAVIGATOR,
                    state: {
                        key: 'rhp-state',
                        index: 1,
                        type: 'stack',
                        stale: false,
                        routeNames: [SCREENS.RIGHT_MODAL.WALLET_STATEMENT, SCREENS.RIGHT_MODAL.MONEY_REQUEST],
                        routes: [
                            {key: 'ws', name: SCREENS.RIGHT_MODAL.WALLET_STATEMENT},
                            {
                                key: 'mr-1',
                                name: SCREENS.RIGHT_MODAL.MONEY_REQUEST,
                                state: {
                                    key: 'mr-state',
                                    index: 1,
                                    type: 'stack',
                                    stale: false,
                                    routeNames: [SCREENS.MONEY_REQUEST.CREATE, SCREENS.MONEY_REQUEST.DYNAMIC_STEP_PARTICIPANTS],
                                    routes: [
                                        {
                                            key: 'mr-create',
                                            name: SCREENS.MONEY_REQUEST.CREATE,
                                            params: {
                                                action: CONST.IOU.ACTION.CREATE,
                                                iouType: CONST.IOU.TYPE.PAY,
                                                transactionID: CONST.IOU.OPTIMISTIC_TRANSACTION_ID,
                                                reportID: String(CONST.DEFAULT_NUMBER_ID),
                                            },
                                        },
                                        {
                                            key: 'mr-participants',
                                            name: SCREENS.MONEY_REQUEST.DYNAMIC_STEP_PARTICIPANTS,
                                            params: {
                                                action: CONST.IOU.ACTION.CREATE,
                                                iouType: CONST.IOU.TYPE.PAY,
                                                transactionID: CONST.IOU.OPTIMISTIC_TRANSACTION_ID,
                                                reportID: String(CONST.DEFAULT_NUMBER_ID),
                                                isFromConfirmation: 'true',
                                            },
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                },
            ],
        });
        const {navigation, dispatch} = buildNavigation(hydratedParticipantsState);

        // When linkTo targets the create screen
        linkTo(navigation, PAY_SOMEONE_ROUTE);

        // Then navigation still dispatches because the focused screen differs
        expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it('does not treat repeated screen params as matching the target route', () => {
        // Given a malformed pending route whose screen param is an array
        const malformedState = buildWalletStatementWithPendingMoneyRequestState({
            screen: [SCREENS.MONEY_REQUEST.CREATE, SCREENS.MONEY_REQUEST.CREATE],
        });
        const {navigation, dispatch} = buildNavigation(malformedState);

        // When linkTo navigates to a valid route
        linkTo(navigation, PAY_SOMEONE_ROUTE);

        // Then it does not falsely match as equal
        expect(dispatch).toHaveBeenCalledTimes(1);
    });
});
