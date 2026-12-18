import conciergeNotificationEligibilityConfig from '@libs/actions/OnyxDerived/configs/conciergeNotificationEligibility';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Report, ReportAction, ReportActions} from '@src/types/onyx';

import type {OnyxCollection} from 'react-native-onyx';

const CONCIERGE_REPORT_ID = '1';
const OTHER_REPORT_ID = '2';
const THREAD_ID = '3';
const NESTED_THREAD_ID = '4';
const TASK_ID = '5';
const TASK_CHILD_THREAD_ID = '6';
const CYCLE_A_ID = '7';
const CYCLE_B_ID = '8';
const USER_ACCOUNT_ID = 100;

function reportCollection(...reports: Report[]): OnyxCollection<Report> {
    return Object.fromEntries(reports.map((report) => [`${ONYXKEYS.COLLECTION.REPORT}${report.reportID}`, report]));
}

function reportActionsCollection(entries: Record<string, ReportAction[]>): OnyxCollection<ReportActions> {
    return Object.fromEntries(
        Object.entries(entries).map(([reportID, actions]) => [
            `${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${reportID}`,
            Object.fromEntries(actions.map((action) => [action.reportActionID, action])),
        ]),
    );
}

const conciergeThread: Report = {
    reportID: THREAD_ID,
    type: CONST.REPORT.TYPE.CHAT,
    parentReportID: CONCIERGE_REPORT_ID,
    parentReportActionID: '10',
};
const nestedThread: Report = {
    reportID: NESTED_THREAD_ID,
    type: CONST.REPORT.TYPE.CHAT,
    parentReportID: THREAD_ID,
    parentReportActionID: '11',
};
const conciergeTask: Report = {
    reportID: TASK_ID,
    type: CONST.REPORT.TYPE.TASK,
    parentReportID: CONCIERGE_REPORT_ID,
    parentReportActionID: '12',
};
const taskChildThread: Report = {
    reportID: TASK_CHILD_THREAD_ID,
    type: CONST.REPORT.TYPE.CHAT,
    parentReportID: TASK_ID,
    parentReportActionID: '13',
};
const otherReport: Report = {
    reportID: OTHER_REPORT_ID,
    type: CONST.REPORT.TYPE.CHAT,
};
const cycleA: Report = {
    reportID: CYCLE_A_ID,
    type: CONST.REPORT.TYPE.CHAT,
    parentReportID: CYCLE_B_ID,
    parentReportActionID: '14',
};
const cycleB: Report = {
    reportID: CYCLE_B_ID,
    type: CONST.REPORT.TYPE.CHAT,
    parentReportID: CYCLE_A_ID,
    parentReportActionID: '15',
};

const userAckAction: ReportAction = {
    reportActionID: '100',
    actionName: CONST.REPORT.ACTIONS.TYPE.ADD_COMMENT,
    actorAccountID: USER_ACCOUNT_ID,
    created: '2026-12-01 10:00:00.000',
};
const conciergeAction: ReportAction = {
    reportActionID: '101',
    actionName: CONST.REPORT.ACTIONS.TYPE.ADD_COMMENT,
    actorAccountID: CONST.ACCOUNT_ID.CONCIERGE,
    created: '2026-12-01 10:01:00.000',
};

describe('conciergeNotificationEligibility', () => {
    it('includes the root DM and chat-thread descendants, excludes tasks and task threads, and ignores cycles and Concierge messages', () => {
        const reports = reportCollection(conciergeThread, nestedThread, conciergeTask, taskChildThread, otherReport, cycleA, cycleB);
        const actions = reportActionsCollection({
            [CONCIERGE_REPORT_ID]: [conciergeAction],
            [THREAD_ID]: [{...userAckAction, isOptimisticAction: true}],
            [NESTED_THREAD_ID]: [{...userAckAction, reportActionID: '102', pendingAction: CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD}],
        });

        const result = conciergeNotificationEligibilityConfig.compute([CONCIERGE_REPORT_ID, reports, actions], {});

        expect(result.chatReportIDs).toEqual({
            [CONCIERGE_REPORT_ID]: true,
            [THREAD_ID]: true,
            [NESTED_THREAD_ID]: true,
        });
        expect(result.acknowledgedAuthorIDs).toEqual({});
    });

    it('preserves reference identity for unrelated report and action updates and proactive Concierge replies', () => {
        const reports = reportCollection(conciergeThread, otherReport);
        const actions = reportActionsCollection({
            [CONCIERGE_REPORT_ID]: [userAckAction],
        });
        const initial = conciergeNotificationEligibilityConfig.compute([CONCIERGE_REPORT_ID, reports, actions], {});

        const afterOtherReportUpdate = conciergeNotificationEligibilityConfig.compute(
            [CONCIERGE_REPORT_ID, reportCollection(conciergeThread, {...otherReport, lastMessageText: 'hi'}), actions],
            {
                currentValue: initial,
                sourceValues: {[ONYXKEYS.COLLECTION.REPORT]: {[`${ONYXKEYS.COLLECTION.REPORT}${OTHER_REPORT_ID}`]: {...otherReport, lastMessageText: 'hi'}}},
            },
        );
        expect(afterOtherReportUpdate).toBe(initial);

        const afterOtherActionUpdate = conciergeNotificationEligibilityConfig.compute(
            [CONCIERGE_REPORT_ID, reports, reportActionsCollection({[CONCIERGE_REPORT_ID]: [userAckAction], [OTHER_REPORT_ID]: [userAckAction]})],
            {
                currentValue: initial,
                sourceValues: {[ONYXKEYS.COLLECTION.REPORT_ACTIONS]: {[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${OTHER_REPORT_ID}`]: {[userAckAction.reportActionID]: userAckAction}}},
            },
        );
        expect(afterOtherActionUpdate).toBe(initial);

        const afterProactiveReply = conciergeNotificationEligibilityConfig.compute(
            [CONCIERGE_REPORT_ID, reports, reportActionsCollection({[CONCIERGE_REPORT_ID]: [userAckAction, conciergeAction]})],
            {
                currentValue: initial,
                sourceValues: {
                    [ONYXKEYS.COLLECTION.REPORT_ACTIONS]: {
                        [`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${CONCIERGE_REPORT_ID}`]: {
                            [userAckAction.reportActionID]: userAckAction,
                            [conciergeAction.reportActionID]: conciergeAction,
                        },
                    },
                },
            },
        );
        expect(afterProactiveReply).toBe(initial);
    });

    it('updates eligibility on thread reparenting, deletion, clearing actions, and Concierge report ID changes', () => {
        const reports = reportCollection(conciergeThread, nestedThread);
        const actions = reportActionsCollection({[THREAD_ID]: [userAckAction]});
        const initial = conciergeNotificationEligibilityConfig.compute([CONCIERGE_REPORT_ID, reports, actions], {});
        expect(initial.acknowledgedAuthorIDs).toEqual({[USER_ACCOUNT_ID]: true});

        const clearedActions = conciergeNotificationEligibilityConfig.compute([CONCIERGE_REPORT_ID, reports, reportActionsCollection({[THREAD_ID]: []})], {
            currentValue: initial,
            sourceValues: {[ONYXKEYS.COLLECTION.REPORT_ACTIONS]: {[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${THREAD_ID}`]: {}}},
        });
        expect(clearedActions.acknowledgedAuthorIDs).toEqual({});

        const reparentedThread: Report = {...conciergeThread, parentReportID: OTHER_REPORT_ID};
        const afterReparent = conciergeNotificationEligibilityConfig.compute([CONCIERGE_REPORT_ID, reportCollection(reparentedThread, nestedThread), actions], {
            currentValue: initial,
            sourceValues: {[ONYXKEYS.COLLECTION.REPORT]: {[`${ONYXKEYS.COLLECTION.REPORT}${THREAD_ID}`]: reparentedThread}},
        });
        expect(afterReparent.chatReportIDs).toEqual({[CONCIERGE_REPORT_ID]: true});
        expect(afterReparent.acknowledgedAuthorIDs).toEqual({});

        const afterSwitch = conciergeNotificationEligibilityConfig.compute(['99', reports, actions], {
            currentValue: initial,
            sourceValues: {},
        });
        expect(afterSwitch.conciergeReportID).toBe('99');
        expect(afterSwitch.acknowledgedAuthorIDs).toEqual({});

        const afterClear = conciergeNotificationEligibilityConfig.compute([undefined, reports, actions], {
            currentValue: afterSwitch,
            sourceValues: {},
        });
        expect(afterClear.chatReportIDs).toEqual({});
        expect(afterClear.acknowledgedAuthorIDs).toEqual({});
    });
});
