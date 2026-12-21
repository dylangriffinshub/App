import {act, render, screen} from '@testing-library/react-native';

import useAllTransactions from '@hooks/useAllTransactions';
import type useOnyx from '@hooks/useOnyx';

import ReceiptStorage from '@libs/ReceiptStorage';
import type * as ReportActionsUtils from '@libs/ReportActionsUtils';

import type AttachmentModalContainerProps from '@pages/media/AttachmentModalScreen/AttachmentModalContainer/types';
import TransactionReceiptModalContent from '@pages/media/AttachmentModalScreen/routes/TransactionReceiptModalContent';

import CONST from '@src/CONST';
import IntlStore from '@src/languages/IntlStore';
import ONYXKEYS from '@src/ONYXKEYS';
import SCREENS from '@src/SCREENS';
import type {Report, Transaction} from '@src/types/onyx';

import type {ComponentProps} from 'react';
import type ReactNative from 'react-native';

import React from 'react';
import Onyx from 'react-native-onyx';

import type {translateLocal as TranslateLocal} from '../utils/TestHelper';

import createMock from '../utils/createMock';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

const mockCaptureOnPDFPageCount = jest.fn<void, [((pageCount: number) => void) | undefined]>();
const getLatestOnPDFPageCount = () => mockCaptureOnPDFPageCount.mock.calls.at(-1)?.[0];

jest.mock('@libs/cropOrRotateImage', () => ({__esModule: true, default: jest.fn()}));
jest.mock('@libs/fetchImage', () => ({__esModule: true, default: jest.fn()}));
jest.mock('@components/ReceiptCropView', () => ({__esModule: true, default: () => null}));
jest.mock('@components/Badge', () => {
    const RN = jest.requireActual<typeof ReactNative>('react-native');
    return ({text}: {text: string}) => <RN.Text testID="receipt-page-count-badge">{text}</RN.Text>;
});
jest.mock('@libs/actions/IOU/Receipt', () => ({
    detachReceipt: jest.fn(),
    navigateToStartStepIfScanFileCannotBeRead: jest.fn(),
    replaceReceipt: jest.fn(),
    setMoneyRequestReceipt: jest.fn(),
}));
jest.mock('@libs/actions/OdometerTransactionUtils', () => ({removeMoneyRequestOdometerImage: jest.fn(), setMoneyRequestOdometerImage: jest.fn()}));
jest.mock('@libs/actions/Report', () => ({openReport: jest.fn()}));
jest.mock('@libs/ReceiptStorage', () => ({__esModule: true, default: {adopt: jest.fn(), toLocalUri: jest.fn(), resolve: jest.fn(), retain: jest.fn()}}));
jest.mock('@libs/Navigation/Navigation', () => ({__esModule: true, default: {goBack: jest.fn(), navigate: jest.fn(), dismissModal: jest.fn()}}));
jest.mock('@libs/ReportActionsUtils', () => ({
    getIOUActionForTransactionID: jest.requireActual<typeof ReportActionsUtils>('@libs/ReportActionsUtils').getIOUActionForTransactionID,
    getReportAction: jest.fn(),
    isTrackExpenseAction: () => false,
    resolveTransactionThreadReport: jest.requireActual<typeof ReportActionsUtils>('@libs/ReportActionsUtils').resolveTransactionThreadReport,
}));
jest.mock('@libs/ReportUtils', () => ({
    canEditFieldOfMoneyRequest: () => true,
    isMoneyRequestReport: () => true,
    isOpenExpenseReport: () => false,
    isReportManager: () => false,
    isTrackExpenseReport: () => false,
}));
jest.mock('@hooks/useAllTransactions', () => ({__esModule: true, default: jest.fn()}));
jest.mock('@hooks/useOnyx', () => ({__esModule: true, default: jest.requireActual<{useOnyx: typeof useOnyx}>('react-native-onyx').useOnyx}));
jest.mock('@hooks/usePolicy', () => ({__esModule: true, default: () => undefined}));
jest.mock('@hooks/useRestartOnOdometerImagesFailure', () => ({__esModule: true, default: jest.fn()}));
jest.mock('@hooks/useConfirmModal', () => ({__esModule: true, default: () => ({showConfirmModal: jest.fn()})}));
jest.mock('@hooks/useNetwork', () => ({__esModule: true, default: () => ({isOffline: false})}));
jest.mock('@hooks/useLocalize', () => {
    const {translateLocal} = jest.requireActual<{translateLocal: typeof TranslateLocal}>('../utils/TestHelper');
    return {__esModule: true, default: () => ({translate: translateLocal})};
});
jest.mock('@hooks/useLazyAsset', () => ({useMemoizedLazyExpensifyIcons: () => ({})}));
jest.mock('@hooks/useThemeStyles', () => ({__esModule: true, default: () => ({})}));
jest.mock('@pages/media/AttachmentModalScreen/routes/hooks/useDownloadAttachment', () => ({__esModule: true, default: () => ({downloadAttachment: jest.fn(), downloadingSources: []})}));

jest.mock('@pages/media/AttachmentModalScreen/AttachmentModalContainer', () => {
    const {View} = jest.requireActual<typeof ReactNative>('react-native');
    const {Children} = jest.requireActual<typeof React>('react');
    function ReceiptContainer({contentProps}: AttachmentModalContainerProps<typeof SCREENS.MONEY_REQUEST.RECEIPT_PREVIEW>) {
        mockCaptureOnPDFPageCount(contentProps.onPDFPageCount);
        return <View>{Children.toArray([contentProps.attachmentOverlay])}</View>;
    }
    return {__esModule: true, default: ReceiptContainer};
});

type ReceiptPreviewProps = ComponentProps<typeof TransactionReceiptModalContent>;
const reportID = '456';
const transactionID = '123';
const draftPdfA = 'blob:https://new.expensify.com/draft-a.pdf';
const draftPdfB = 'blob:https://new.expensify.com/draft-b.pdf';

describe('TransactionReceiptModalContent PDF page count', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
        return IntlStore.load(CONST.LOCALES.EN);
    });

    beforeEach(async () => {
        jest.clearAllMocks();
        await Onyx.clear();
        await Onyx.set(`${ONYXKEYS.COLLECTION.REPORT}${reportID}`, createMock<Report>({reportID, type: CONST.REPORT.TYPE.EXPENSE}));
        await Onyx.set(ONYXKEYS.SESSION, {accountID: 1});
        jest.mocked(ReceiptStorage.resolve).mockImplementation((source) => (typeof source === 'string' ? source : undefined));
        jest.mocked(useAllTransactions).mockReturnValue({});
    });

    it('shows "Page 1 of N" for a local draft multi-page PDF once its count is detected', async () => {
        await Onyx.set(
            `${ONYXKEYS.COLLECTION.TRANSACTION_DRAFT}${transactionID}`,
            createMock<Transaction>({
                transactionID,
                reportID,
                receipt: {source: draftPdfA, filename: 'receipt.pdf', type: 'application/pdf', pageCount: null},
            }),
        );

        render(
            <TransactionReceiptModalContent
                navigation={createMock<ReceiptPreviewProps['navigation']>({goBack: jest.fn()})}
                route={{
                    key: 'receipt-preview',
                    name: SCREENS.MONEY_REQUEST.RECEIPT_PREVIEW,
                    params: {action: CONST.IOU.ACTION.CREATE, iouType: CONST.IOU.TYPE.SUBMIT, reportID, transactionID},
                }}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.queryByTestId('receipt-page-count-badge')).toBeNull();
        expect(getLatestOnPDFPageCount()).toBeDefined();

        act(() => getLatestOnPDFPageCount()?.(4));
        expect(screen.getByTestId('receipt-page-count-badge')).toHaveTextContent('Page 1 of 4');
    });

    it('hides the pill for a single-page draft PDF', async () => {
        await Onyx.set(
            `${ONYXKEYS.COLLECTION.TRANSACTION_DRAFT}${transactionID}`,
            createMock<Transaction>({
                transactionID,
                reportID,
                receipt: {source: draftPdfA, filename: 'single.pdf', type: 'application/pdf', pageCount: null},
            }),
        );

        render(
            <TransactionReceiptModalContent
                navigation={createMock<ReceiptPreviewProps['navigation']>({goBack: jest.fn()})}
                route={{
                    key: 'receipt-preview',
                    name: SCREENS.MONEY_REQUEST.RECEIPT_PREVIEW,
                    params: {action: CONST.IOU.ACTION.CREATE, iouType: CONST.IOU.TYPE.SUBMIT, reportID, transactionID},
                }}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        act(() => getLatestOnPDFPageCount()?.(1));
        expect(screen.queryByTestId('receipt-page-count-badge')).toBeNull();
    });

    it('drops the detected page count immediately when the draft PDF source changes', async () => {
        await Onyx.set(
            `${ONYXKEYS.COLLECTION.TRANSACTION_DRAFT}${transactionID}`,
            createMock<Transaction>({
                transactionID,
                reportID,
                receipt: {source: draftPdfA, filename: 'first.pdf', type: 'application/pdf', pageCount: null},
            }),
        );

        render(
            <TransactionReceiptModalContent
                navigation={createMock<ReceiptPreviewProps['navigation']>({goBack: jest.fn()})}
                route={{
                    key: 'receipt-preview',
                    name: SCREENS.MONEY_REQUEST.RECEIPT_PREVIEW,
                    params: {action: CONST.IOU.ACTION.CREATE, iouType: CONST.IOU.TYPE.SUBMIT, reportID, transactionID},
                }}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        act(() => getLatestOnPDFPageCount()?.(5));
        expect(screen.getByTestId('receipt-page-count-badge')).toHaveTextContent('Page 1 of 5');

        await Onyx.set(
            `${ONYXKEYS.COLLECTION.TRANSACTION_DRAFT}${transactionID}`,
            createMock<Transaction>({
                transactionID,
                reportID,
                receipt: {source: draftPdfB, filename: 'second.pdf', type: 'application/pdf', pageCount: null},
            }),
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.queryByTestId('receipt-page-count-badge')).toBeNull();
    });

    it('shows the stored server page count immediately without requesting re-detection', async () => {
        const transaction = createMock<Transaction>({
            transactionID,
            reportID,
            receipt: {
                source: 'https://www.expensify.com/receipts/w_multi.pdf',
                filename: 'receipt.pdf',
                type: 'application/pdf',
                pageCount: 3,
                state: CONST.IOU.RECEIPT_STATE.SCAN_COMPLETE,
            },
        });
        jest.mocked(useAllTransactions).mockReturnValue({[`${ONYXKEYS.COLLECTION.TRANSACTION}${transactionID}`]: transaction});

        render(
            <TransactionReceiptModalContent
                navigation={createMock<ReceiptPreviewProps['navigation']>({goBack: jest.fn()})}
                route={{
                    key: 'receipt',
                    name: SCREENS.TRANSACTION_RECEIPT,
                    params: {reportID, transactionID},
                }}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByTestId('receipt-page-count-badge')).toHaveTextContent('Page 1 of 3');
        expect(getLatestOnPDFPageCount()).toBeUndefined();
    });

    it('does not show a PDF page count pill or request detection for map-based distance receipts', async () => {
        const transaction = createMock<Transaction>({
            transactionID,
            reportID,
            iouRequestType: CONST.IOU.REQUEST_TYPE.DISTANCE_MAP,
            receipt: {
                source: 'https://www.expensify.com/receipts/w_map.pdf',
                filename: 'map.pdf',
                type: 'application/pdf',
                pageCount: 3,
                state: CONST.IOU.RECEIPT_STATE.SCAN_COMPLETE,
            },
        });
        jest.mocked(useAllTransactions).mockReturnValue({[`${ONYXKEYS.COLLECTION.TRANSACTION}${transactionID}`]: transaction});

        render(
            <TransactionReceiptModalContent
                navigation={createMock<ReceiptPreviewProps['navigation']>({goBack: jest.fn()})}
                route={{
                    key: 'receipt',
                    name: SCREENS.TRANSACTION_RECEIPT,
                    params: {reportID, transactionID},
                }}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.queryByTestId('receipt-page-count-badge')).toBeNull();
        expect(getLatestOnPDFPageCount()).toBeUndefined();
    });
});
