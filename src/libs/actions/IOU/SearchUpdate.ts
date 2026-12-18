import type {QueryFilterKey, SearchFilterKey, SearchQueryJSON} from '@components/Search/types';

import DateUtils from '@libs/DateUtils';
import getSearchTimeGroupingDateKey from '@libs/getSearchTimeGroupingDateKey';
import {getTransactionDisplayAmount, isExpenseReport, isOptimisticPersonalDetail} from '@libs/ReportUtils';
import {buildCannedSearchQuery, buildSearchQueryJSON, buildSearchQueryString, getCurrentSearchQueryJSON, getFilterFromQuery} from '@libs/SearchQueryUtils';
import {getSuggestedSearches, isEligibleForStatus} from '@libs/SearchSuggestionUtils';
import type {SearchGroupKey} from '@libs/SearchUIUtils';
import {getCurrency, getMerchant} from '@libs/TransactionUtils';
import {isInvalidMerchantValue} from '@libs/ValidationUtils';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type * as OnyxTypes from '@src/types/onyx';
import type {Participant} from '@src/types/onyx/IOU';
import type * as OnyxCommon from '@src/types/onyx/OnyxCommon';
import type {CurrentUserPersonalDetails} from '@src/types/onyx/PersonalDetails';
import type {OnyxData} from '@src/types/onyx/Request';
import type {SearchGroup, SearchGroupBase, SearchResultDataType} from '@src/types/onyx/SearchResults';

import type {NullishDeep, OnyxEntry, OnyxUpdate} from 'react-native-onyx';

import Onyx from 'react-native-onyx';

import {getAllSnapshots, getCurrentUserPersonalDetails} from './index';

type ExpenseReportStatusPredicate = (expenseReport: OnyxEntry<OnyxTypes.Report>, transactionReportID?: string) => boolean;

const expenseReportStatusFilterMapping: Record<string, ExpenseReportStatusPredicate> = {
    [CONST.SEARCH.STATUS.EXPENSE.DRAFTS]: (expenseReport) => expenseReport?.stateNum === CONST.REPORT.STATE_NUM.OPEN && expenseReport?.statusNum === CONST.REPORT.STATUS_NUM.OPEN,
    [CONST.SEARCH.STATUS.EXPENSE.OUTSTANDING]: (expenseReport) =>
        expenseReport?.stateNum === CONST.REPORT.STATE_NUM.SUBMITTED && expenseReport?.statusNum === CONST.REPORT.STATUS_NUM.SUBMITTED,
    [CONST.SEARCH.STATUS.EXPENSE.APPROVED]: (expenseReport) => expenseReport?.stateNum === CONST.REPORT.STATE_NUM.APPROVED && expenseReport?.statusNum === CONST.REPORT.STATUS_NUM.APPROVED,
    [CONST.SEARCH.STATUS.EXPENSE.PAID]: (expenseReport) =>
        (expenseReport?.stateNum ?? 0) >= CONST.REPORT.STATE_NUM.APPROVED && expenseReport?.statusNum === CONST.REPORT.STATUS_NUM.REIMBURSED,
    [CONST.SEARCH.STATUS.EXPENSE.DONE]: (expenseReport) => expenseReport?.stateNum === CONST.REPORT.STATE_NUM.APPROVED && expenseReport?.statusNum === CONST.REPORT.STATUS_NUM.CLOSED,
    [CONST.SEARCH.STATUS.EXPENSE.UNREPORTED]: (expenseReport, transactionReportID) => !expenseReport && transactionReportID !== CONST.REPORT.TRASH_REPORT_ID,
    [CONST.SEARCH.STATUS.EXPENSE.DELETED]: (_expenseReport, transactionReportID) => transactionReportID === CONST.REPORT.TRASH_REPORT_ID,
};

type GetSearchOnyxUpdateParams = {
    transaction: OnyxTypes.Transaction;
    participant?: Participant;
    currentUserPersonalDetails?: CurrentUserPersonalDetails;
    iouReport?: OnyxEntry<OnyxTypes.Report>;
    iouAction?: OnyxEntry<OnyxTypes.ReportAction>;
    policy?: OnyxEntry<OnyxTypes.Policy>;
    isFromOneTransactionReport?: boolean;
    isInvoice?: boolean;
    transactionThreadReportID: string | undefined;
    previousMoneyRequestAction?: {
        reportID: string;
        reportActionID: string;
    };
};

//  Determines whether the current search results should be optimistically updated
function shouldOptimisticallyUpdateSearch(
    currentSearchQueryJSON: Readonly<SearchQueryJSON>,
    iouReport: OnyxEntry<OnyxTypes.Report>,
    isInvoice: boolean | undefined,
    currentUserAccountID: number,
    transaction?: OnyxEntry<OnyxTypes.Transaction>,
) {
    if (
        currentSearchQueryJSON.type !== CONST.SEARCH.DATA_TYPES.INVOICE &&
        currentSearchQueryJSON.type !== CONST.SEARCH.DATA_TYPES.EXPENSE &&
        currentSearchQueryJSON.type !== CONST.SEARCH.DATA_TYPES.EXPENSE_REPORT
    ) {
        return false;
    }

    const currentSearchPolicyIDs = getFilterFromQuery(currentSearchQueryJSON, CONST.SEARCH.SYNTAX_FILTER_KEYS.POLICY_ID);
    if (currentSearchPolicyIDs.value?.length) {
        if (!iouReport?.policyID) {
            if (!currentSearchPolicyIDs.isNegated) {
                return false;
            }
        } else if (!currentSearchPolicyIDs.isNegated && !currentSearchPolicyIDs.value.includes(iouReport.policyID)) {
            return false;
        } else if (currentSearchPolicyIDs.isNegated && currentSearchPolicyIDs.value.includes(iouReport.policyID)) {
            return false;
        }
    }

    const shouldOptimisticallyUpdateByStatus = isEligibleForStatus(currentSearchQueryJSON, iouReport, transaction?.reportID);
    if (!shouldOptimisticallyUpdateByStatus) {
        return false;
    }

    // Merchant filters can be checked locally, so matching expenses must not wait for a server response, especially offline.
    const merchantFilters = currentSearchQueryJSON.flatFilters.filter((filter) => filter.key === CONST.SEARCH.SYNTAX_FILTER_KEYS.MERCHANT);
    if (merchantFilters.length) {
        if (!transaction) {
            return false;
        }
        const merchant = getMerchant(transaction).toLowerCase();
        const matchesMerchantFilters = merchantFilters.every(({filters}) => {
            // Values in a positive clause are alternatives; a negated clause must exclude every listed value.
            if (filters.at(0)?.operator === CONST.SEARCH.SYNTAX_OPERATORS.NOT_EQUAL_TO) {
                return filters.every((filter) => merchant !== String(filter.value).toLowerCase());
            }
            return filters.some((filter) => {
                const value = String(filter.value).toLowerCase();
                if (filter.operator === CONST.SEARCH.SYNTAX_OPERATORS.CONTAINS) {
                    return merchant.includes(value);
                }
                return filter.operator === CONST.SEARCH.SYNTAX_OPERATORS.EQUAL_TO && merchant === value;
            });
        });
        if (!matchesMerchantFilters) {
            return false;
        }
    }

    const suggestedSearches = getSuggestedSearches(currentUserAccountID);
    const submitQueryJSON = suggestedSearches[CONST.SEARCH.SEARCH_KEYS.SUBMIT].searchQueryJSON;
    const approveQueryJSON = suggestedSearches[CONST.SEARCH.SEARCH_KEYS.APPROVE].searchQueryJSON;
    const unapprovedCashSimilarSearchHash = suggestedSearches[CONST.SEARCH.SEARCH_KEYS.UNAPPROVED_CASH].similarSearchHash;

    const validSearchTypes =
        (!isInvoice && currentSearchQueryJSON.type === CONST.SEARCH.DATA_TYPES.EXPENSE) ||
        (isInvoice && currentSearchQueryJSON.type === CONST.SEARCH.DATA_TYPES.INVOICE) ||
        (iouReport?.type === CONST.REPORT.TYPE.EXPENSE && currentSearchQueryJSON.type === CONST.SEARCH.DATA_TYPES.EXPENSE_REPORT);

    // The Spend footer's selections restrict nothing — they pick which figures the footer prints — so the query is judged
    // as if they were not there, and a new expense still lands on the list, which matters most offline.
    const FOOTER_FILTER_KEYS = new Set<SearchFilterKey>([
        CONST.SEARCH.SYNTAX_FILTER_KEYS.FOOTER_COUNT,
        CONST.SEARCH.SYNTAX_FILTER_KEYS.FOOTER_TOTAL,
        CONST.SEARCH.SYNTAX_FILTER_KEYS.FOOTER_CURRENCY,
    ]);
    const flatFilters = currentSearchQueryJSON.flatFilters.filter((filter) => !FOOTER_FILTER_KEYS.has(filter.key) && filter.key !== CONST.SEARCH.SYNTAX_FILTER_KEYS.MERCHANT);

    // `status` and `policyID` are regular filters now, but they used to be root keys. They are already accounted for by the
    // status/policyID checks above, so they don't count as restrictive flat filters when deciding whether to optimistically update.
    const hasNoFlatFilters = flatFilters.every((filter) => filter.key === CONST.SEARCH.SYNTAX_FILTER_KEYS.STATUS || filter.key === CONST.SEARCH.SYNTAX_FILTER_KEYS.POLICY_ID);

    const onlyFromFilter = flatFilters.length === 1 ? flatFilters.at(0) : undefined;
    const matchesFromQuery: boolean =
        onlyFromFilter?.key === CONST.SEARCH.SYNTAX_FILTER_KEYS.FROM &&
        onlyFromFilter.filters.some((f) => f.operator === CONST.SEARCH.SYNTAX_OPERATORS.EQUAL_TO && String(f.value) === String(currentUserAccountID));

    const matchesSubmitQuery =
        submitQueryJSON?.similarSearchHash === currentSearchQueryJSON.similarSearchHash && expenseReportStatusFilterMapping[CONST.SEARCH.STATUS.EXPENSE.DRAFTS](iouReport);

    const matchesApproveQuery =
        approveQueryJSON?.similarSearchHash === currentSearchQueryJSON.similarSearchHash && expenseReportStatusFilterMapping[CONST.SEARCH.STATUS.EXPENSE.OUTSTANDING](iouReport);

    const matchesUnapprovedCashQuery =
        unapprovedCashSimilarSearchHash === currentSearchQueryJSON.similarSearchHash &&
        isExpenseReport(iouReport) &&
        (expenseReportStatusFilterMapping[CONST.SEARCH.STATUS.EXPENSE.DRAFTS](iouReport) || expenseReportStatusFilterMapping[CONST.SEARCH.STATUS.EXPENSE.OUTSTANDING](iouReport)) &&
        transaction?.reimbursable;

    const matchesFilterQuery = hasNoFlatFilters || matchesFromQuery || matchesSubmitQuery || matchesApproveQuery || matchesUnapprovedCashQuery;

    return shouldOptimisticallyUpdateByStatus && validSearchTypes && matchesFilterQuery;
}

/**
 * The default Spend > Expenses and Reports pages render from the canned suggested-search snapshots
 * (`type:expense` / `type:expense_report`). Those snapshots normally get their `search.inputQuery`
 * only from the `search()` action when the page is actually opened (see Search.ts).
 * If the user never opened the page before going offline, that snapshot has no recorded query, so the
 * fan-out loop in `getSearchOnyxUpdate` never patches the snapshot the page reads and it stays empty.
 *
 * These canned queries are deterministic and don't depend on a visit, so we register their hashes here
 * and let the existing loop patch them exactly as it would after a visit. This is cheap: the query
 * strings are trivial to build and `buildSearchQueryJSON` is internally cached.
 */
function getDefaultSearchQueriesByHash(): Record<string, string> {
    const defaultQueryStrings = [buildCannedSearchQuery(), buildCannedSearchQuery({type: CONST.SEARCH.DATA_TYPES.EXPENSE_REPORT})];
    const queriesByHash: Record<string, string> = {};
    for (const queryString of defaultQueryStrings) {
        const queryJSON = buildSearchQueryJSON(queryString);
        if (!queryJSON) {
            continue;
        }
        queriesByHash[queryJSON.hash] = queryString;
    }
    return queriesByHash;
}

type OptimisticGroupDescriptor = {
    groupKey: SearchGroupKey;
    existingGroup: SearchGroup | undefined;
    buildGroup: (base: SearchGroupBase) => SearchGroup;
    subSnapshotFilter?: {kind: 'value'; key: QueryFilterKey; value: string | number} | {kind: 'dateRange'; start: string; end: string};
};

function isSnapshotGroupKey(key: string): key is SearchGroupKey {
    return key.startsWith(CONST.SEARCH.GROUP_PREFIX);
}

function normalizeMerchantGroupValue(rawMerchant: string | undefined): string {
    if (!rawMerchant || rawMerchant === CONST.SEARCH.MERCHANT_EMPTY_VALUE || rawMerchant === CONST.TRANSACTION.UNKNOWN_MERCHANT || isInvalidMerchantValue(rawMerchant)) {
        return '';
    }
    return rawMerchant;
}

function isEmptyTagValue(tag: string | undefined): boolean {
    return !tag || tag === CONST.SEARCH.TAG_UNTAGGED_GROUP_VALUE;
}

function getTransactionDateParts(transaction: OnyxTypes.Transaction): {datePart: string; year: number; month: number; quarter: number} | undefined {
    const rawDate = transaction.modifiedCreated || transaction.created || '';
    const datePart = rawDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
        return undefined;
    }
    const year = parseInt(datePart.slice(0, 4), 10);
    const month = parseInt(datePart.slice(5, 7), 10);
    if (Number.isNaN(year) || Number.isNaN(month) || month < 1 || month > 12) {
        return undefined;
    }
    return {datePart, year, month, quarter: Math.floor((month - 1) / 3) + 1};
}

function findExistingGroupEntry(data: Partial<SearchResultDataType> | undefined, predicate: (group: SearchGroup) => boolean): [SearchGroupKey, SearchGroup] | undefined {
    if (!data) {
        return undefined;
    }
    for (const key of Object.keys(data)) {
        if (!isSnapshotGroupKey(key)) {
            continue;
        }
        const entry = data[key];
        if (entry && predicate(entry)) {
            return [key, entry];
        }
    }
    return undefined;
}

/**
 * Resolves the optimistic group row and optional drill-down sub-snapshot filter for client-derivable groupings.
 * Reuses an existing snapshot group key when present so optimistic updates never duplicate server-keyed rows.
 */
function resolveDateOptimisticGroup(
    groupBy:
        | typeof CONST.SEARCH.GROUP_BY.DAY
        | typeof CONST.SEARCH.GROUP_BY.MONTH
        | typeof CONST.SEARCH.GROUP_BY.QUARTER
        | typeof CONST.SEARCH.GROUP_BY.YEAR
        | typeof CONST.SEARCH.GROUP_BY.WEEK,
    transaction: OnyxTypes.Transaction,
    existingData: Partial<SearchResultDataType> | undefined,
): OptimisticGroupDescriptor | undefined {
    const dateParts = getTransactionDateParts(transaction);
    if (!dateParts) {
        return undefined;
    }
    const {datePart, year, month, quarter} = dateParts;

    if (groupBy === CONST.SEARCH.GROUP_BY.DAY) {
        const existing = findExistingGroupEntry(existingData, (group) => 'day' in group && group.day === datePart);
        return {
            groupKey: existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}day_${datePart}`,
            existingGroup: existing?.[1],
            buildGroup: (base) => ({...base, day: datePart}),
            subSnapshotFilter: {kind: 'dateRange', start: datePart, end: datePart},
        };
    }
    if (groupBy === CONST.SEARCH.GROUP_BY.MONTH) {
        const monthRange = DateUtils.getMonthDateRange(year, month);
        if (!monthRange) {
            return undefined;
        }
        const existing = findExistingGroupEntry(existingData, (group) => 'month' in group && group.year === year && group.month === month);
        return {
            groupKey: existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}month_${year}_${month}`,
            existingGroup: existing?.[1],
            buildGroup: (base) => ({...base, year, month}),
            subSnapshotFilter: {kind: 'dateRange', start: monthRange.start, end: monthRange.end},
        };
    }
    if (groupBy === CONST.SEARCH.GROUP_BY.QUARTER) {
        const quarterRange = DateUtils.getQuarterDateRange(year, quarter);
        if (!quarterRange) {
            return undefined;
        }
        const existing = findExistingGroupEntry(existingData, (group) => 'quarter' in group && group.year === year && group.quarter === quarter);
        return {
            groupKey: existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}quarter_${year}_${quarter}`,
            existingGroup: existing?.[1],
            buildGroup: (base) => ({...base, year, quarter}),
            subSnapshotFilter: {kind: 'dateRange', start: quarterRange.start, end: quarterRange.end},
        };
    }
    if (groupBy === CONST.SEARCH.GROUP_BY.YEAR) {
        const yearRange = DateUtils.getYearDateRange(year);
        if (!yearRange) {
            return undefined;
        }
        const existing = findExistingGroupEntry(existingData, (group) => 'year' in group && !('month' in group) && !('quarter' in group) && group.year === year);
        return {
            groupKey: existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}year_${year}`,
            existingGroup: existing?.[1],
            buildGroup: (base) => ({...base, year}),
            subSnapshotFilter: {kind: 'dateRange', start: yearRange.start, end: yearRange.end},
        };
    }
    // Match only an existing server-bucketed week so we never guess a mismatched week start day.
    const existing = findExistingGroupEntry(existingData, (group) => {
        if (!('week' in group) || !group.week) {
            return false;
        }
        const range = DateUtils.getWeekDateRange(group.week);
        return datePart >= range.start && datePart <= range.end;
    });
    if (!existing || !('week' in existing[1])) {
        return undefined;
    }
    const existingWeek = existing[1].week;
    const weekRange = DateUtils.getWeekDateRange(existingWeek);
    return {
        groupKey: existing[0],
        existingGroup: existing[1],
        buildGroup: (base) => ({...base, week: existingWeek}),
        subSnapshotFilter: {kind: 'dateRange', start: weekRange.start, end: weekRange.end},
    };
}

function resolveOptimisticGroup(
    queryJSON: Readonly<SearchQueryJSON>,
    transaction: OnyxTypes.Transaction,
    fromAccountID: number,
    existingData: Partial<SearchResultDataType> | undefined,
): OptimisticGroupDescriptor | undefined {
    switch (queryJSON.groupBy) {
        case CONST.SEARCH.GROUP_BY.FROM: {
            const groupKey = `${CONST.SEARCH.GROUP_PREFIX}${fromAccountID}` as const;
            const existingGroup = existingData?.[groupKey];
            return {
                groupKey,
                existingGroup,
                buildGroup: (base) => ({...base, accountID: fromAccountID}),
                subSnapshotFilter: {kind: 'value', key: CONST.SEARCH.SYNTAX_FILTER_KEYS.FROM, value: fromAccountID},
            };
        }
        case CONST.SEARCH.GROUP_BY.MERCHANT: {
            const merchant = normalizeMerchantGroupValue(getMerchant(transaction));
            const merchantLower = merchant.toLowerCase();
            const existing = findExistingGroupEntry(existingData, (group) => 'merchant' in group && normalizeMerchantGroupValue(group.merchant).toLowerCase() === merchantLower);
            const resolvedMerchant = existing && 'merchant' in existing[1] ? existing[1].merchant : merchant;
            const groupKey: SearchGroupKey = existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}merchant_${encodeURIComponent(merchantLower)}`;
            return {
                groupKey,
                existingGroup: existing?.[1],
                buildGroup: (base) => ({...base, merchant: resolvedMerchant}),
                subSnapshotFilter: {kind: 'value', key: CONST.SEARCH.SYNTAX_FILTER_KEYS.MERCHANT, value: resolvedMerchant || CONST.SEARCH.MERCHANT_EMPTY_VALUE},
            };
        }
        case CONST.SEARCH.GROUP_BY.CATEGORY: {
            const category = transaction.category ?? '';
            const existing = findExistingGroupEntry(existingData, (group) => 'category' in group && group.category === category);
            const groupKey: SearchGroupKey = existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}category_${encodeURIComponent(category.toLowerCase())}`;
            return {
                groupKey,
                existingGroup: existing?.[1],
                buildGroup: (base) => ({...base, category}),
                subSnapshotFilter: {kind: 'value', key: CONST.SEARCH.SYNTAX_FILTER_KEYS.CATEGORY, value: category || CONST.SEARCH.CATEGORY_EMPTY_VALUE},
            };
        }
        case CONST.SEARCH.GROUP_BY.TAG: {
            // Dependent tags carry server-assigned level/parent paths that cannot be derived locally.
            if (findExistingGroupEntry(existingData, (group) => 'tag' in group && group.tagLevel !== undefined)) {
                return undefined;
            }
            const tag = transaction.tag ?? '';
            const isEmptyTag = isEmptyTagValue(tag);
            const existing = findExistingGroupEntry(existingData, (group) => 'tag' in group && group.tagLevel === undefined && (isEmptyTag ? isEmptyTagValue(group.tag) : group.tag === tag));
            const resolvedTag = existing && 'tag' in existing[1] ? existing[1].tag : tag;
            const groupKey: SearchGroupKey = existing?.[0] ?? `${CONST.SEARCH.GROUP_PREFIX}tag_${encodeURIComponent(isEmptyTag ? '' : tag.toLowerCase())}`;
            return {
                groupKey,
                existingGroup: existing?.[1],
                buildGroup: (base) => ({...base, tag: resolvedTag}),
                subSnapshotFilter: {kind: 'value', key: CONST.SEARCH.SYNTAX_FILTER_KEYS.TAG, value: isEmptyTagValue(resolvedTag) ? CONST.SEARCH.TAG_EMPTY_VALUE : resolvedTag},
            };
        }
        case CONST.SEARCH.GROUP_BY.DAY:
        case CONST.SEARCH.GROUP_BY.MONTH:
        case CONST.SEARCH.GROUP_BY.QUARTER:
        case CONST.SEARCH.GROUP_BY.YEAR:
        case CONST.SEARCH.GROUP_BY.WEEK:
            return resolveDateOptimisticGroup(queryJSON.groupBy, transaction, existingData);
        case CONST.SEARCH.GROUP_BY.CARD: {
            if (transaction.cardID === undefined) {
                return undefined;
            }
            const existing = findExistingGroupEntry(existingData, (group) => 'cardID' in group && group.cardID === transaction.cardID);
            if (!existing || !('cardID' in existing[1])) {
                return undefined;
            }
            const existingCardGroup = existing[1];
            return {
                groupKey: existing[0],
                existingGroup: existingCardGroup,
                buildGroup: (base) => ({...existingCardGroup, ...base}),
                subSnapshotFilter: {kind: 'value', key: CONST.SEARCH.SYNTAX_FILTER_KEYS.CARD_ID, value: existingCardGroup.cardID},
            };
        }
        default:
            return undefined;
    }
}

function buildGroupSubSnapshotQueryJSON(queryJSON: Readonly<SearchQueryJSON>, filter: NonNullable<OptimisticGroupDescriptor['subSnapshotFilter']>): SearchQueryJSON | undefined {
    const isFromGroup = queryJSON.groupBy === CONST.SEARCH.GROUP_BY.FROM;
    if (filter.kind === 'dateRange') {
        const dateFilterKey = getSearchTimeGroupingDateKey(queryJSON);
        // Skip synthetic date sub-snapshots when the parent query already has a date filter that would trim the range.
        if (queryJSON.flatFilters.some((existingFilter) => existingFilter.key === dateFilterKey)) {
            return undefined;
        }
        const newFlatFilters = [
            ...queryJSON.flatFilters,
            {
                key: dateFilterKey,
                filters: [
                    {operator: CONST.SEARCH.SYNTAX_OPERATORS.GREATER_THAN_OR_EQUAL_TO, value: filter.start},
                    {operator: CONST.SEARCH.SYNTAX_OPERATORS.LOWER_THAN_OR_EQUAL_TO, value: filter.end},
                ],
            },
        ];
        return buildSearchQueryJSON(
            buildSearchQueryString({
                ...queryJSON,
                groupBy: undefined,
                limit: undefined,
                sortBy: CONST.SEARCH.TABLE_COLUMNS.DATE,
                sortOrder: CONST.SEARCH.SORT_ORDER.DESC,
                flatFilters: newFlatFilters,
            }),
        );
    }

    const newFlatFilters = queryJSON.flatFilters.filter(
        (existingFilter) => existingFilter.key !== filter.key || (!isFromGroup && existingFilter.filters.every((item) => item.operator === CONST.SEARCH.SYNTAX_OPERATORS.NOT_EQUAL_TO)),
    );
    newFlatFilters.push({
        key: filter.key,
        filters: [{operator: CONST.SEARCH.SYNTAX_OPERATORS.EQUAL_TO, value: filter.value}],
    });
    return buildSearchQueryJSON(
        buildSearchQueryString({
            ...queryJSON,
            groupBy: undefined,
            // Must match buildSpecificGroupQuery, which drops `limit` so it only bounds the group count.
            // `limit` is part of the query hash, so keeping it here would write the snapshot under a hash the group row never reads.
            limit: undefined,
            ...(isFromGroup ? {} : {sortBy: CONST.SEARCH.TABLE_COLUMNS.DATE, sortOrder: CONST.SEARCH.SORT_ORDER.DESC}),
            flatFilters: newFlatFilters,
        }),
    );
}

function getSearchOnyxUpdate({
    participant,
    transaction,
    iouReport,
    iouAction,
    policy,
    transactionThreadReportID,
    isFromOneTransactionReport,
    isInvoice,
    previousMoneyRequestAction,
    currentUserPersonalDetails: passedCurrentUserPersonalDetails,
}: GetSearchOnyxUpdateParams):
    | {optimisticData: Array<OnyxUpdate<typeof ONYXKEYS.COLLECTION.SNAPSHOT | typeof ONYXKEYS.SEARCH_SNAPSHOT_ACCESS>>; successData: Array<OnyxUpdate<typeof ONYXKEYS.COLLECTION.SNAPSHOT>>}
    | undefined {
    const toAccountID = participant?.accountID;
    // Callers that already have the current user's details (e.g. read from the CurrentUserPersonalDetails context) pass them in.
    // The rest fall back to the Onyx subscription until they are migrated.
    const currentUserPersonalDetails = passedCurrentUserPersonalDetails ?? getCurrentUserPersonalDetails();
    const fromAccountID = currentUserPersonalDetails?.accountID;

    if (toAccountID === undefined || fromAccountID === undefined) {
        return;
    }

    // Common transaction payload merged into every matching snapshot.
    const baseSnapshotData: NullishDeep<SearchResultDataType> = {};
    baseSnapshotData[ONYXKEYS.PERSONAL_DETAILS_LIST] = {
        [toAccountID]: {
            accountID: toAccountID,
            displayName: participant?.displayName,
            login: participant?.login,
        },
        [fromAccountID]: {
            accountID: fromAccountID,
            avatar: currentUserPersonalDetails?.avatar,
            displayName: currentUserPersonalDetails?.displayName,
            login: currentUserPersonalDetails?.login,
        },
    };
    const hasGenuineModifiedMerchant = !!transaction.modifiedMerchant && !isInvalidMerchantValue(transaction.modifiedMerchant);
    baseSnapshotData[`${ONYXKEYS.COLLECTION.TRANSACTION}${transaction.transactionID}`] = {
        ...(transactionThreadReportID && {transactionThreadReportID}),
        ...(isFromOneTransactionReport && {isFromOneTransactionReport}),
        ...transaction,
        // Onyx.merge can't clear a key by spreading `undefined`, so a stale snapshot `modifiedMerchant` (e.g. the
        // `(none)`/`Expense` placeholder a self-DM split inherits) would win over `merchant` in `isMerchantMissing`
        // and show a false "Missing Merchant". Clear it with `''` unless it's a genuine user edit (#99500).
        modifiedMerchant: hasGenuineModifiedMerchant ? transaction.modifiedMerchant : '',
        modifiedAmount: transaction.modifiedAmount ?? '',
        modifiedCurrency: transaction.modifiedCurrency ?? '',
        modifiedCreated: transaction.modifiedCreated ?? transaction.created,
    };
    if (policy) {
        baseSnapshotData[`${ONYXKEYS.COLLECTION.POLICY}${policy.id}`] = policy;
    }
    if (iouReport) {
        baseSnapshotData[`${ONYXKEYS.COLLECTION.REPORT}${iouReport.reportID}`] = iouReport;
    }
    if (iouAction?.reportActionID) {
        const actionReportID = iouReport?.reportID ?? iouAction.reportID;
        if (actionReportID && actionReportID !== CONST.REPORT.UNREPORTED_REPORT_ID) {
            baseSnapshotData[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${actionReportID}`] = {[iouAction.reportActionID]: iouAction};
        }
    }
    if (previousMoneyRequestAction) {
        baseSnapshotData[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${previousMoneyRequestAction.reportID}`] = {
            [previousMoneyRequestAction.reportActionID]: {
                originalMessage: {
                    IOUTransactionID: null,
                },
            },
        };
    }

    const isOptimisticToAccountData = isOptimisticPersonalDetail(toAccountID);
    const optimisticData: Array<OnyxUpdate<typeof ONYXKEYS.COLLECTION.SNAPSHOT>> = [];
    const successData: Array<OnyxUpdate<typeof ONYXKEYS.COLLECTION.SNAPSHOT>> = [];
    const writtenHashes = new Set<number>();
    const allSnapshots = getAllSnapshots() ?? {};

    const writeForQuery = (queryJSON: Readonly<SearchQueryJSON>, existingSnapshot: OnyxEntry<OnyxTypes.SearchResults>) => {
        if (writtenHashes.has(queryJSON.hash)) {
            return;
        }
        if (!shouldOptimisticallyUpdateSearch(queryJSON, iouReport, isInvoice, fromAccountID, transaction)) {
            return;
        }

        const snapshotData: NullishDeep<SearchResultDataType> = {...baseSnapshotData};

        const transactionKey = `${ONYXKEYS.COLLECTION.TRANSACTION}${transaction.transactionID}` as const;
        const alreadyInSnapshot = !!existingSnapshot?.data?.[transactionKey];
        const optimisticGroup = queryJSON.groupBy ? resolveOptimisticGroup(queryJSON, transaction, fromAccountID, existingSnapshot?.data) : undefined;
        if (optimisticGroup && !alreadyInSnapshot) {
            const {groupKey, existingGroup, buildGroup} = optimisticGroup;
            // The group total is in the group's currency, so we can't add an amount in a different currency to it
            const transactionCurrency = getCurrency(transaction);
            const isSameCurrencyAsGroup = !existingGroup?.currency || transactionCurrency === existingGroup.currency;
            const isNewNonFromGroup = !existingGroup && queryJSON.groupBy !== CONST.SEARCH.GROUP_BY.FROM;
            snapshotData[groupKey] = buildGroup({
                count: (existingGroup?.count ?? 0) + 1,
                total: (existingGroup?.total ?? 0) + (isSameCurrencyAsGroup ? getTransactionDisplayAmount(transaction, iouReport, policy) : 0),
                currency: existingGroup?.currency ?? transactionCurrency,
                ...(isNewNonFromGroup ? {pendingAction: CONST.RED_BRICK_ROAD_PENDING_ACTION.ADD} : {}),
            });
        }

        optimisticData.push({
            onyxMethod: Onyx.METHOD.MERGE,
            key: `${ONYXKEYS.COLLECTION.SNAPSHOT}${queryJSON.hash}` as const,
            value: {
                search: {
                    // `hash` is what makes an optimistically-created snapshot renderable. The Search page gates
                    // rendering on `isSearchDataLoaded`, which requires `snapshot.search.hash === queryJSON.hash`.
                    // When the page was visited before, `search()` already stamped this hash on the snapshot, so a
                    // partial MERGE renders; on a never-visited page the snapshot is created by this MERGE, so it
                    // must carry the hash itself or `isSearchDataLoaded` stays false and the page shows "Nothing to show".
                    hash: queryJSON.hash,
                    type: queryJSON.type,
                    hasResults: true,
                    isLoading: false,
                },
                data: snapshotData,
            },
        });
        writtenHashes.add(queryJSON.hash);

        if (isOptimisticToAccountData) {
            // The optimistic personal detail is cleared from PERSONAL_DETAILS_LIST on API success, but the snapshot's report still references
            // that optimistic accountID via report.managerID. Re-merging the personal detail into the snapshot in successData prevents the
            // "To" column from briefly going blank before Search API delivers the real data.
            // See https://github.com/Expensify/App/issues/61310 for more information.
            successData.push({
                onyxMethod: Onyx.METHOD.MERGE,
                key: `${ONYXKEYS.COLLECTION.SNAPSHOT}${queryJSON.hash}` as const,
                value: {
                    data: {
                        [ONYXKEYS.PERSONAL_DETAILS_LIST]: {
                            [toAccountID]: {
                                accountID: toAccountID,
                                displayName: participant?.displayName,
                                login: participant?.login,
                            },
                        },
                    },
                },
            });
        }

        // For client-derivable grouped views, also pre-populate the per-group transactions snapshot
        // so that opening the group row immediately shows the new transaction.
        if (optimisticGroup?.subSnapshotFilter) {
            const groupTransactionsQueryJSON = buildGroupSubSnapshotQueryJSON(queryJSON, optimisticGroup.subSnapshotFilter);

            if (groupTransactionsQueryJSON?.hash && !writtenHashes.has(groupTransactionsQueryJSON.hash)) {
                optimisticData.push({
                    onyxMethod: Onyx.METHOD.MERGE,
                    key: `${ONYXKEYS.COLLECTION.SNAPSHOT}${groupTransactionsQueryJSON.hash}` as const,
                    value: {
                        search: {
                            // See the note above: the per-group snapshot must carry its own hash to be renderable when created optimistically.
                            hash: groupTransactionsQueryJSON.hash,
                            type: groupTransactionsQueryJSON.type,
                            offset: 0,
                            hasMoreResults: false,
                            hasResults: true,
                            isLoading: false,
                        },
                        data: baseSnapshotData,
                    },
                });
                writtenHashes.add(groupTransactionsQueryJSON.hash);
            }
        }
    };

    // 1. Always cover the currently-active search query. Its snapshot may not exist yet
    //    (e.g. user opened the filter for the first time while offline), but Onyx MERGE will create it.
    const currentSearchQueryJSON = getCurrentSearchQueryJSON();
    if (currentSearchQueryJSON) {
        writeForQuery(currentSearchQueryJSON, allSnapshots[`${ONYXKEYS.COLLECTION.SNAPSHOT}${currentSearchQueryJSON.hash}`]);
    }

    // 2. Update every other loaded snapshot whose recorded query also matches this transaction.
    //    This catches cases like creating an expense from a chat while a `from:<me>` filter or
    //    `groupBy:from` view is loaded but not the currently active search. Each snapshot records the
    //    query it was searched with in `search.inputQuery` (see Search.ts), so an evicted snapshot drops out on its own.
    //    The deterministic default canned hashes (see getDefaultSearchQueriesByHash) are also patched so the
    //    default Spend > Expenses / Reports pages are patched even when they were never visited. Recorded
    //    queries take precedence so a real visited entry is never shadowed by the canned default.
    const defaultQueriesByHash = getDefaultSearchQueriesByHash();
    const snapshotPrefixLength = ONYXKEYS.COLLECTION.SNAPSHOT.length;
    for (const [snapshotKey, snapshot] of Object.entries(allSnapshots)) {
        const inputQuery = snapshot?.search?.inputQuery;
        if (!inputQuery) {
            continue;
        }
        delete defaultQueriesByHash[snapshotKey.slice(snapshotPrefixLength)];
        const queryJSON = buildSearchQueryJSON(inputQuery);
        if (!queryJSON) {
            continue;
        }
        writeForQuery(queryJSON, snapshot);
    }
    for (const [hashString, queryString] of Object.entries(defaultQueriesByHash)) {
        if (!queryString) {
            continue;
        }
        const queryJSON = buildSearchQueryJSON(queryString);
        if (!queryJSON) {
            continue;
        }
        writeForQuery(queryJSON, allSnapshots[`${ONYXKEYS.COLLECTION.SNAPSHOT}${hashString}`]);
    }

    if (optimisticData.length === 0) {
        return;
    }

    // Written with the snapshots so a snapshot this batch creates or restores after an eviction always has an access record
    const lastAccessed = Date.now();
    const accessUpdate: OnyxUpdate<typeof ONYXKEYS.SEARCH_SNAPSHOT_ACCESS> = {
        onyxMethod: Onyx.METHOD.MERGE,
        key: ONYXKEYS.SEARCH_SNAPSHOT_ACCESS,
        value: Object.fromEntries([...writtenHashes].map((hash) => [hash, {lastAccessed}])),
    };

    return {
        optimisticData: [...optimisticData, accessUpdate],
        successData,
    };
}

/**
 * Marks whole group rows as pending delete in a grouped search snapshot.
 *
 * A group row's own snapshot entry is the only thing that outlives its child transactions: the children are
 * cleared from their per-group sub-snapshot as soon as the delete succeeds, while the group entry survives until
 * the next Search response drops it. Flagging the entry is what keeps the row out of the list across that gap.
 *
 * The flag needs no successData: the Search response replaces the whole snapshot, so it clears itself.
 */
function getGroupPendingDeleteOnyxUpdate(hash: number | undefined, groupKeys: SearchGroupKey[]): OnyxData<typeof ONYXKEYS.COLLECTION.SNAPSHOT> | undefined {
    if (hash === undefined || groupKeys.length === 0) {
        return;
    }

    const buildGroupData = (pendingAction: OnyxCommon.PendingAction | null): NullishDeep<SearchResultDataType> => {
        const groupData: NullishDeep<SearchResultDataType> = {};
        for (const groupKey of groupKeys) {
            groupData[groupKey] = {pendingAction};
        }
        return groupData;
    };

    return {
        optimisticData: [
            {
                onyxMethod: Onyx.METHOD.MERGE,
                key: `${ONYXKEYS.COLLECTION.SNAPSHOT}${hash}` as const,
                value: {data: buildGroupData(CONST.RED_BRICK_ROAD_PENDING_ACTION.DELETE)},
            },
        ],
        failureData: [
            {
                onyxMethod: Onyx.METHOD.MERGE,
                key: `${ONYXKEYS.COLLECTION.SNAPSHOT}${hash}` as const,
                value: {data: buildGroupData(null)},
            },
        ],
    };
}

export {getGroupPendingDeleteOnyxUpdate, getSearchOnyxUpdate, shouldOptimisticallyUpdateSearch};
