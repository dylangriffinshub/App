import {isAddCommentAction} from '@libs/ReportActionsUtils';
import {isChatThread} from '@libs/ReportUtils';

import createOnyxDerivedValueConfig from '@userActions/OnyxDerived/createOnyxDerivedValueConfig';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {ConciergeNotificationEligibilityDerivedValue, Report, ReportActions} from '@src/types/onyx';

import type {OnyxCollection, OnyxEntry} from 'react-native-onyx';

const EMPTY_ELIGIBILITY: ConciergeNotificationEligibilityDerivedValue = {
    chatReportIDs: {},
    acknowledgedAuthorsByReportID: {},
    acknowledgedAuthorIDs: {},
};

/**
 * Returns true only when `report` is a chat thread whose entire parent chain up to
 * `conciergeReportID` also consists of chat threads. Non-chat children such as Concierge
 * onboarding tasks (and threads inside them) are excluded.
 */
function isEligibleConciergeDescendant(report: OnyxEntry<Report>, conciergeReportID: string, reports: OnyxCollection<Report>): boolean {
    if (!report?.reportID || report.reportID === conciergeReportID) {
        return false;
    }

    const visitedReportIDs = new Set<string>();
    let currentReport: OnyxEntry<Report> = report;

    while (currentReport?.reportID && !visitedReportIDs.has(currentReport.reportID)) {
        if (!isChatThread(currentReport)) {
            return false;
        }
        visitedReportIDs.add(currentReport.reportID);
        if (currentReport.parentReportID === conciergeReportID) {
            return true;
        }
        currentReport = currentReport.parentReportID ? reports?.[`${ONYXKEYS.COLLECTION.REPORT}${currentReport.parentReportID}`] : undefined;
    }

    return false;
}

/** Only acknowledged adds from non-Concierge actors qualify; later edits, deletions, or their errors keep eligibility. */
function collectAcknowledgedAuthors(actions: OnyxEntry<ReportActions>): Record<number, true> | undefined {
    let authors: Record<number, true> | undefined;
    for (const action of Object.values(actions ?? {})) {
        if (
            !isAddCommentAction(action) ||
            action.actorAccountID === undefined ||
            action.actorAccountID === CONST.ACCOUNT_ID.CONCIERGE ||
            action.isOptimisticAction ||
            action.pendingAction === CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD
        ) {
            continue;
        }
        authors ??= {};
        authors[action.actorAccountID] = true;
    }
    return authors;
}

function areAuthorSetsEqual(previous: Record<number, true> | undefined, next: Record<number, true> | undefined): boolean {
    if (previous === next) {
        return true;
    }
    if (!previous || !next) {
        return false;
    }
    const previousKeys = Object.keys(previous);
    const nextKeys = Object.keys(next);
    if (previousKeys.length !== nextKeys.length) {
        return false;
    }
    return previousKeys.every((key) => !!next[Number(key)]);
}

function rebuildAuthorUnion(acknowledgedAuthorsByReportID: Record<string, Record<number, true>>): Record<number, true> {
    const union: Record<number, true> = {};
    for (const reportAuthors of Object.values(acknowledgedAuthorsByReportID)) {
        for (const accountID of Object.keys(reportAuthors)) {
            union[Number(accountID)] = true;
        }
    }
    return union;
}

function buildFullEligibility(conciergeReportID: string, reports: OnyxCollection<Report>, allReportActions: OnyxCollection<ReportActions>): ConciergeNotificationEligibilityDerivedValue {
    const chatReportIDs: Record<string, true> = {[conciergeReportID]: true};
    for (const report of Object.values(reports ?? {})) {
        if (report?.reportID && isEligibleConciergeDescendant(report, conciergeReportID, reports)) {
            chatReportIDs[report.reportID] = true;
        }
    }

    const acknowledgedAuthorsByReportID: Record<string, Record<number, true>> = {};
    for (const reportID of Object.keys(chatReportIDs)) {
        const authors = collectAcknowledgedAuthors(allReportActions?.[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${reportID}`]);
        if (authors) {
            acknowledgedAuthorsByReportID[reportID] = authors;
        }
    }

    return {
        conciergeReportID,
        chatReportIDs,
        acknowledgedAuthorsByReportID,
        acknowledgedAuthorIDs: rebuildAuthorUnion(acknowledgedAuthorsByReportID),
    };
}

/**
 * Maintains the set of eligible Concierge chat reports (root DM plus chat-thread descendants)
 * and the non-Concierge accountIDs with an acknowledged message in any of those reports.
 * Computed once incrementally so ReportFooter reads a single derived key instead of walking
 * ancestors or scanning reportActions in every mounted footer, and remains accurate when the
 * user navigates into newly created threads, sibling threads, or deep-linked reloads.
 */
export default createOnyxDerivedValueConfig({
    key: ONYXKEYS.DERIVED.RAM_ONLY_CONCIERGE_NOTIFICATION_ELIGIBILITY,
    dependencies: [ONYXKEYS.CONCIERGE_REPORT_ID, ONYXKEYS.COLLECTION.REPORT, ONYXKEYS.COLLECTION.REPORT_ACTIONS],
    compute: ([conciergeReportID, reports, allReportActions], {currentValue, sourceValues}) => {
        if (!conciergeReportID) {
            return currentValue && currentValue.conciergeReportID === undefined ? currentValue : EMPTY_ELIGIBILITY;
        }

        if (!currentValue || !sourceValues || currentValue.conciergeReportID !== conciergeReportID) {
            return buildFullEligibility(conciergeReportID, reports, allReportActions);
        }

        const reportUpdates = sourceValues[ONYXKEYS.COLLECTION.REPORT];
        if (reportUpdates) {
            const hasTopologyChange = Object.keys(reportUpdates).some((reportKey) => {
                const reportID = reportKey.slice(ONYXKEYS.COLLECTION.REPORT.length);
                if (reportID === conciergeReportID) {
                    return false;
                }
                const wasEligible = !!currentValue.chatReportIDs[reportID];
                const isEligible = isEligibleConciergeDescendant(reports?.[reportKey], conciergeReportID, reports);
                return wasEligible !== isEligible;
            });

            if (hasTopologyChange) {
                return buildFullEligibility(conciergeReportID, reports, allReportActions);
            }
        }

        const actionUpdates = sourceValues[ONYXKEYS.COLLECTION.REPORT_ACTIONS];
        if (!actionUpdates) {
            return currentValue;
        }

        let nextAuthorsByReportID: Record<string, Record<number, true>> | undefined;
        for (const actionsKey of Object.keys(actionUpdates)) {
            const reportID = actionsKey.slice(ONYXKEYS.COLLECTION.REPORT_ACTIONS.length);
            if (!currentValue.chatReportIDs[reportID]) {
                continue;
            }
            const nextAuthors = collectAcknowledgedAuthors(allReportActions?.[actionsKey]);
            if (areAuthorSetsEqual(currentValue.acknowledgedAuthorsByReportID[reportID], nextAuthors)) {
                continue;
            }
            nextAuthorsByReportID ??= {...currentValue.acknowledgedAuthorsByReportID};
            if (nextAuthors) {
                nextAuthorsByReportID[reportID] = nextAuthors;
            } else {
                delete nextAuthorsByReportID[reportID];
            }
        }

        if (!nextAuthorsByReportID) {
            return currentValue;
        }

        return {
            conciergeReportID,
            chatReportIDs: currentValue.chatReportIDs,
            acknowledgedAuthorsByReportID: nextAuthorsByReportID,
            acknowledgedAuthorIDs: rebuildAuthorUnion(nextAuthorsByReportID),
        };
    },
});
