import {act, render} from '@testing-library/react-native';

import ArchivedReportFooter from '@components/ArchivedReportFooter';

import CONST from '@src/CONST';
import IntlStore from '@src/languages/IntlStore';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Report, ReportAction} from '@src/types/onyx';

import React from 'react';
import Onyx from 'react-native-onyx';

import type * as TestHelper from '../../utils/TestHelper';

import createRandomReportAction from '../../utils/collections/reportActions';
import {createRandomReport} from '../../utils/collections/reports';
import waitForBatchedUpdatesWithAct from '../../utils/waitForBatchedUpdatesWithAct';

const TEST_REPORT_ID = '9001';
const mockCurrentUserAccountID = 5;

const mockBannerPropsHolder: {current?: {text?: string; shouldRenderHTML?: boolean; shouldShowIcon?: boolean}} = {current: undefined};

jest.mock('@components/Banner', () => ({
    __esModule: true,
    default: (props: {text?: string; shouldRenderHTML?: boolean; shouldShowIcon?: boolean}) => {
        mockBannerPropsHolder.current = props;
        return null;
    },
}));

jest.mock('@hooks/useThemeStyles', () => () => ({chatFooterBanner: {}}));
jest.mock('@hooks/useCurrentUserPersonalDetails', () => () => ({accountID: mockCurrentUserAccountID}));
jest.mock('@hooks/useLocalize', () => {
    const {translateLocal, formatPhoneNumber} = jest.requireActual<typeof TestHelper>('../../utils/TestHelper');
    return () => ({
        translate: translateLocal,
        formatPhoneNumber,
    });
});

function buildInvoiceReport(overrides: Partial<Report> = {}): Report {
    return {
        ...createRandomReport(Number(TEST_REPORT_ID), CONST.REPORT.CHAT_TYPE.INVOICE),
        reportID: TEST_REPORT_ID,
        policyID: 'sender-policy-id',
        policyName: 'Sender Workspace',
        ...overrides,
    };
}

function buildClosedAction(originalMessage: Record<string, unknown>): ReportAction {
    return {
        ...createRandomReportAction(1),
        actionName: CONST.REPORT.ACTIONS.TYPE.CLOSED,
        actorAccountID: mockCurrentUserAccountID,
        originalMessage,
    };
}

describe('ArchivedReportFooter', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
        return IntlStore.load(CONST.LOCALES.EN);
    });

    beforeEach(() => {
        mockBannerPropsHolder.current = undefined;
        return Onyx.clear();
    });

    it('renders the archived receiver workspace name when reason is invoiceReceiverPolicyArchived', async () => {
        const closedAction = buildClosedAction({
            policyName: 'Sender Workspace',
            receiverPolicyName: 'Receiver Workspace',
            reason: 'invoiceReceiverPolicyArchived',
        });

        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${TEST_REPORT_ID}`, buildInvoiceReport());
        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
            [closedAction.reportActionID]: closedAction,
        });

        render(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(true);
        expect(mockBannerPropsHolder.current?.text).toBe('This chat is no longer active because <strong>Receiver Workspace</strong> is an archived workspace.');
    });

    it('HTML-escapes receiverPolicyName when reason is invoiceReceiverPolicyArchived', async () => {
        const closedAction = buildClosedAction({
            policyName: 'Sender Workspace',
            receiverPolicyName: 'Receiver <Corp & Co>',
            reason: 'invoiceReceiverPolicyArchived',
        });

        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${TEST_REPORT_ID}`, buildInvoiceReport());
        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
            [closedAction.reportActionID]: closedAction,
        });

        render(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(true);
        expect(mockBannerPropsHolder.current?.text).toBe('This chat is no longer active because <strong>Receiver &lt;Corp &amp; Co&gt;</strong> is an archived workspace.');
    });

    it('falls back to Unavailable workspace without leaking sender name when invoiceReceiverPolicyArchived omits receiverPolicyName', async () => {
        const closedAction = buildClosedAction({
            policyName: 'Sender Workspace',
            reason: 'invoiceReceiverPolicyArchived',
        });

        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${TEST_REPORT_ID}`, buildInvoiceReport());
        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
            [closedAction.reportActionID]: closedAction,
        });

        render(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(true);
        expect(mockBannerPropsHolder.current?.text).not.toContain('Sender Workspace');
        expect(mockBannerPropsHolder.current?.text).toBe('This chat is no longer active because <strong>Unavailable workspace</strong> is an archived workspace.');
    });

    it('preserves invoiceReceiverPolicyDeleted, policyArchived, and default banners', async () => {
        const deletedAction = buildClosedAction({
            policyName: 'Sender Workspace',
            receiverPolicyName: 'Deleted Receiver WS',
            reason: CONST.REPORT.ARCHIVE_REASON.INVOICE_RECEIVER_POLICY_DELETED,
        });

        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${TEST_REPORT_ID}`, buildInvoiceReport());
        await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
            [deletedAction.reportActionID]: deletedAction,
        });

        const {rerender} = render(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(true);
        expect(mockBannerPropsHolder.current?.text).toBe('This chat is no longer active because <strong>Deleted Receiver WS</strong> is no longer an active workspace.');

        const archivedAction = buildClosedAction({
            policyName: 'Sender Workspace',
            reason: CONST.REPORT.ARCHIVE_REASON.POLICY_ARCHIVED,
        });
        await act(async () => {
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
                [archivedAction.reportActionID]: archivedAction,
            });
        });

        rerender(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(true);
        expect(mockBannerPropsHolder.current?.text).toBe('This chat is no longer active because <strong>Sender Workspace</strong> is an archived workspace.');

        const defaultAction = buildClosedAction({
            policyName: 'Sender Workspace',
            reason: CONST.REPORT.ARCHIVE_REASON.DEFAULT,
        });
        await act(async () => {
            await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${TEST_REPORT_ID}`, {
                [defaultAction.reportActionID]: defaultAction,
            });
        });

        rerender(<ArchivedReportFooter reportID={TEST_REPORT_ID} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockBannerPropsHolder.current?.shouldRenderHTML).toBe(false);
        expect(mockBannerPropsHolder.current?.text).toBe('This chat room has been archived.');
    });
});
