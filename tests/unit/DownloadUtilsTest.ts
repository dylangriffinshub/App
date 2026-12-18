import alert from '@components/Alert';

import createDownloadLink from '@libs/fileDownload/createDownloadLink.web';
import type {FileDownload} from '@libs/fileDownload/types';
import openExternalLink from '@libs/openExternalLink';

import createMock from '../utils/createMock';
import {translateLocal} from '../utils/TestHelper';

jest.mock('@components/Alert', () => jest.fn());
jest.mock('@libs/ApiUtils', () => ({
    ...jest.requireActual<Record<string, unknown>>('@libs/ApiUtils'),
    getApiRoot: () => 'https://www.expensify.com/api/',
}));
jest.mock('@libs/Network/getAPIAuthorizationHeader', () => jest.fn(() => undefined));
jest.mock('@libs/Network/NetworkStore', () => ({
    getAuthToken: () => undefined,
}));
jest.mock('@libs/openExternalLink', () => jest.fn());
jest.mock('@libs/tryResolveUrlFromApiRoot', () => jest.fn((url: string) => url));

// Jest resolves native modules by default, so load the web downloader by its explicit file name.
const fetchFileDownload = jest.requireActual<{default: FileDownload}>('@libs/fileDownload/DownloadUtils.web.ts').default;

const CONFIRMATION_WAIT_MS = 5_000;
const REVOKE_WINDOW_MS = 60_000;
const BLOB_URL = 'blob:https://staging.new.expensify.com/receipt-123';
const RECEIPT_URL = 'https://www.expensify.com/api/chat-attachments/1/w_receipt.pdf';

function createMockFetchResponse(contentType: string, blob: Blob, ok = true): Response {
    const headers = createMock<Headers>({
        get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null),
    });
    return createMock<Response>({
        ok,
        headers,
        blob: () => Promise.resolve(blob),
    });
}

describe('createDownloadLink and fetchFileDownload (web)', () => {
    const originalFetch = global.fetch;
    let createObjectURL: jest.SpyInstance<string, [Blob | MediaSource]>;
    let revokeObjectURL: jest.SpyInstance<void, [string]>;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        createObjectURL = jest.spyOn(URL, 'createObjectURL').mockReturnValue(BLOB_URL);
        revokeObjectURL = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    });

    afterEach(() => {
        global.fetch = originalFetch;
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    it('keeps the Blob URL alive past a confirmation dialog delay before revoking it', () => {
        // Given a hidden anchor download triggered for a generated Blob URL
        const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function mockClick(this: HTMLAnchorElement) {
            expect(this.download).toBe('receipt.pdf');
            expect(this.href).toBe(BLOB_URL);
            expect(document.body.contains(this)).toBe(true);
        });

        // When the download link is clicked
        createDownloadLink(BLOB_URL, 'receipt.pdf');

        // Then the anchor is removed immediately, while the Blob URL stays valid past 0 ms and a multi-second prompt delay
        expect(click).toHaveBeenCalledTimes(1);
        expect(document.querySelector(`a[href="${BLOB_URL}"]`)).toBeNull();

        jest.advanceTimersByTime(0);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        jest.advanceTimersByTime(CONFIRMATION_WAIT_MS);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        // And the Blob URL is revoked after the cleanup window elapses
        jest.advanceTimersByTime(REVOKE_WINDOW_MS - CONFIRMATION_WAIT_MS);
        expect(revokeObjectURL).toHaveBeenCalledWith(BLOB_URL);
    });

    it('still revokes the Blob URL after the cleanup window when clicking throws', () => {
        // Given clicking the anchor throws synchronously
        const error = new Error('Download blocked');
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
            throw error;
        });

        // When creating the download link
        expect(() => createDownloadLink(BLOB_URL, 'receipt.pdf')).toThrow(error);

        // Then the anchor is removed and revocation waits until the cleanup window
        expect(document.querySelector(`a[href="${BLOB_URL}"]`)).toBeNull();
        jest.advanceTimersByTime(0);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        jest.advanceTimersByTime(REVOKE_WINDOW_MS);
        expect(revokeObjectURL).toHaveBeenCalledWith(BLOB_URL);
    });

    it('creates a typed binary Blob and keeps its URL alive across iOS Safari confirmation latency', async () => {
        // Given a receipt PDF response fetched from the API root
        const responseBlob = new Blob(['%PDF-1.7'], {type: 'application/pdf'});
        let clickedDownloadName = '';
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function mockClick(this: HTMLAnchorElement) {
            clickedDownloadName = this.download;
        });
        global.fetch = jest.fn(() => Promise.resolve(createMockFetchResponse('application/pdf', responseBlob)));

        // When the receipt is downloaded on web
        await fetchFileDownload(translateLocal, RECEIPT_URL, 'w_receipt.pdf');

        // Then the created Blob carries a non-empty binary MIME type and keeps its timestamped filename
        const createdBlob = createObjectURL.mock.calls.at(0)?.at(0);
        expect(createdBlob).toBeInstanceOf(Blob);
        expect(createdBlob instanceof Blob ? createdBlob.type : '').toBe('application/octet-stream');
        expect(clickedDownloadName).toMatch(/^w_receipt-\d{4}-\d{2}-\d{2} .+\.pdf$/);

        // And the Blob URL remains valid long enough for the user to confirm the prompt
        jest.advanceTimersByTime(CONFIRMATION_WAIT_MS);
        expect(revokeObjectURL).not.toHaveBeenCalled();

        jest.advanceTimersByTime(REVOKE_WINDOW_MS - CONFIRMATION_WAIT_MS);
        expect(revokeObjectURL).toHaveBeenCalledWith(BLOB_URL);
    });

    it('preserves external link fallback and JSON error handling for PDF downloads', async () => {
        // Given an off-origin URL
        await fetchFileDownload(translateLocal, 'https://other.example.com/file.pdf', 'file.pdf');
        expect(openExternalLink).toHaveBeenCalledWith('https://other.example.com/file.pdf');

        // And given a JSON error response for a PDF download
        const onDownloadFailed = jest.fn();
        global.fetch = jest.fn(() => Promise.resolve(createMockFetchResponse('application/json', new Blob(['{"jsonCode":400}'], {type: 'application/json'}))));

        await fetchFileDownload(translateLocal, RECEIPT_URL, 'w_receipt.pdf', '', false, undefined, 'get', onDownloadFailed);
        expect(onDownloadFailed).toHaveBeenCalledTimes(1);
        expect(alert).not.toHaveBeenCalled();
        expect(createObjectURL).not.toHaveBeenCalled();
    });
});
