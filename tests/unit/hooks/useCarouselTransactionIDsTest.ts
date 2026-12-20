import {act, renderHook} from '@testing-library/react-native';

import useCarouselTransactionIDs from '@hooks/useCarouselTransactionIDs';

import {CAROUSEL_SOURCE, clearActiveTransactionIDs, setActiveTransactionIDs} from '@libs/actions/TransactionThreadNavigation';

import ONYXKEYS from '@src/ONYXKEYS';
import type {Transaction} from '@src/types/onyx';

import Onyx from 'react-native-onyx';

import createRandomTransaction from '../../utils/collections/transaction';
import waitForBatchedUpdatesWithAct from '../../utils/waitForBatchedUpdatesWithAct';

const REPORT_ID = 'report1';
const OPTIMISTIC_HOLD_REPORT_ID = 'optHoldReport';
const REAL_NEW_REPORT_ID = 'realNewReport';
const TX_MANUAL = 'txManual';
const TX_SCAN_FAILED = 'txScanFailed';
const TX_THIRD = 'txThird';

function buildTransaction(transactionID: string, reportID: string, index: number): Transaction {
    return {...createRandomTransaction(index), transactionID, reportID};
}

describe('useCarouselTransactionIDs', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        await Onyx.clear();
        await clearActiveTransactionIDs();
        await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_MANUAL}`, buildTransaction(TX_MANUAL, REPORT_ID, 0));
        await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, buildTransaction(TX_SCAN_FAILED, REPORT_ID, 1));
        await Onyx.set(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_THIRD}`, buildTransaction(TX_THIRD, REPORT_ID, 2));
        await waitForBatchedUpdatesWithAct();
    });

    afterEach(async () => {
        await clearActiveTransactionIDs();
    });

    it('drops a scan-failed expense moved off a reportPreview carousel and restores it on rollback', async () => {
        // Given a report preview carousel with a manual expense and a scan-failed expense on the same report
        await setActiveTransactionIDs([TX_MANUAL, TX_SCAN_FAILED], {source: CAROUSEL_SOURCE.reportPreview(REPORT_ID)});
        const {result} = renderHook(() => useCarouselTransactionIDs());
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED]);

        // When Pay optimistically moves the scan-failed expense to a new report (same Onyx update Hold.ts emits)
        await act(async () => {
            await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: OPTIMISTIC_HOLD_REPORT_ID});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL]);

        // And when reconciliation points the moved expense at the backend-created report
        await act(async () => {
            await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: REAL_NEW_REPORT_ID});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL]);

        // And when payment fails and failureData restores the original reportID
        await act(async () => {
            await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: REPORT_ID});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED]);
    });

    it.each([
        ['report', CAROUSEL_SOURCE.report(REPORT_ID)],
        ['reportRow', CAROUSEL_SOURCE.reportRow(REPORT_ID)],
        ['reportPreview', CAROUSEL_SOURCE.reportPreview(REPORT_ID)],
    ])('shrinks a 3-expense %s carousel to the two remaining expenses when one moves out', async (_label, source) => {
        await setActiveTransactionIDs([TX_MANUAL, TX_SCAN_FAILED, TX_THIRD], {source});
        const {result} = renderHook(() => useCarouselTransactionIDs());
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED, TX_THIRD]);

        await act(async () => {
            await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: REAL_NEW_REPORT_ID});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_THIRD]);
    });

    it('preserves cross-report search carousels when a transaction moves to another report', async () => {
        await setActiveTransactionIDs([TX_MANUAL, TX_SCAN_FAILED], {source: CAROUSEL_SOURCE.search(1234), snapshotHash: 1234});
        const {result} = renderHook(() => useCarouselTransactionIDs());
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED]);

        await act(async () => {
            await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: REAL_NEW_REPORT_ID});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED]);
    });

    it('re-evaluates membership immediately when the active carousel source changes with the same IDs', async () => {
        await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_MANUAL}`, {reportID: REAL_NEW_REPORT_ID});
        await Onyx.merge(`${ONYXKEYS.COLLECTION.TRANSACTION}${TX_SCAN_FAILED}`, {reportID: REAL_NEW_REPORT_ID});
        await setActiveTransactionIDs([TX_MANUAL, TX_SCAN_FAILED], {source: CAROUSEL_SOURCE.reportPreview(REPORT_ID)});
        const {result} = renderHook(() => useCarouselTransactionIDs());
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([]);

        await act(async () => {
            await setActiveTransactionIDs([TX_MANUAL, TX_SCAN_FAILED], {source: CAROUSEL_SOURCE.reportPreview(REAL_NEW_REPORT_ID)});
        });
        await waitForBatchedUpdatesWithAct();
        expect(result.current.transactionIDs).toEqual([TX_MANUAL, TX_SCAN_FAILED]);
    });
});
