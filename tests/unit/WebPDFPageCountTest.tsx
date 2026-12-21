import {act, render} from '@testing-library/react-native';

import type {PDFViewProps} from '@components/PDFView/types';

import {getRulesDocumentSourceURL} from '@libs/PolicyUtils';

import ONYXKEYS from '@src/ONYXKEYS';

import type {ComponentType} from 'react';

import React from 'react';
import Onyx from 'react-native-onyx';

import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';

const MOCK_JWT_AUTH_TOKEN = 'eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiIxIn0.c2Vzc2lvbg';
const mockDestroy = jest.fn(() => Promise.resolve());
const mockGetDocument = jest.fn<{promise: Promise<{numPages: number}>; destroy: () => Promise<void>}, [unknown]>();

jest.mock('react-fast-pdf', () => ({
    PDFPreviewer: () => null,
    pdfjs: {
        getDocument: (params: unknown) => mockGetDocument(params),
    },
}));
jest.mock('@components/PDFView/PDFPasswordForm', () => () => null);
jest.mock('@userActions/CanvasSize', () => ({retrieveMaxCanvasArea: jest.fn(), retrieveMaxCanvasHeight: jest.fn(), retrieveMaxCanvasWidth: jest.fn()}));

const RULES_DOCUMENT_URL = getRulesDocumentSourceURL('https://s3.amazonaws.com/policy-documents/rules.pdf', '1', 'encryptedAuthToken');

describe('web PDFView page count reporting', () => {
    const PDFView = jest.requireActual<{default: ComponentType<PDFViewProps>}>('@components/PDFView/index.web.tsx').default;

    beforeAll(() => Onyx.init({keys: ONYXKEYS}));

    beforeEach(async () => {
        jest.clearAllMocks();
        mockDestroy.mockResolvedValue(undefined);
        await Onyx.set(ONYXKEYS.SESSION, {authToken: MOCK_JWT_AUTH_TOKEN});
        await waitForBatchedUpdates();
    });

    it('reads numPages via pdfjs.getDocument when onPDFPageCount is provided and destroys the task', async () => {
        const onPDFPageCount = jest.fn();
        mockGetDocument.mockReturnValue({
            promise: Promise.resolve({numPages: 4}),
            destroy: mockDestroy,
        });

        render(
            <PDFView
                sourceURL="blob:https://new.expensify.com/draft.pdf"
                onLoadComplete={jest.fn()}
                onPDFPageCount={onPDFPageCount}
            />,
        );

        await act(async () => {
            await Promise.resolve();
        });

        expect(mockGetDocument).toHaveBeenCalledWith(expect.objectContaining({url: 'blob:https://new.expensify.com/draft.pdf'}));
        expect(onPDFPageCount).toHaveBeenCalledWith(4);
        expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it('forwards the Authorization header only for API PDFs', async () => {
        mockGetDocument.mockReturnValue({
            promise: Promise.resolve({numPages: 2}),
            destroy: mockDestroy,
        });

        render(
            <PDFView
                sourceURL={RULES_DOCUMENT_URL}
                onLoadComplete={jest.fn()}
                onPDFPageCount={jest.fn()}
            />,
        );

        await act(async () => {
            await Promise.resolve();
        });

        expect(mockGetDocument).toHaveBeenCalledWith(expect.objectContaining({url: RULES_DOCUMENT_URL, httpHeaders: {Authorization: `Bearer ${MOCK_JWT_AUTH_TOKEN}`}}));
    });

    it('does not call pdfjs.getDocument when onPDFPageCount is omitted', async () => {
        render(
            <PDFView
                sourceURL="blob:https://new.expensify.com/chat.pdf"
                onLoadComplete={jest.fn()}
            />,
        );

        await act(async () => {
            await Promise.resolve();
        });

        expect(mockGetDocument).not.toHaveBeenCalled();
    });

    it('ignores password or load errors without throwing or reporting a page count', async () => {
        const onPDFPageCount = jest.fn();
        mockGetDocument.mockReturnValue({
            promise: Promise.reject(new Error('Password required')),
            destroy: mockDestroy,
        });

        render(
            <PDFView
                sourceURL="blob:https://new.expensify.com/protected.pdf"
                onLoadComplete={jest.fn()}
                onPDFPageCount={onPDFPageCount}
            />,
        );

        await act(async () => {
            await Promise.resolve();
        });

        expect(onPDFPageCount).not.toHaveBeenCalled();
    });

    it('destroys the loading task and ignores late results after unmount', async () => {
        const onPDFPageCount = jest.fn();
        let resolveDoc!: (doc: {numPages: number}) => void;
        mockGetDocument.mockReturnValue({
            promise: new Promise<{numPages: number}>((resolve) => {
                resolveDoc = resolve;
            }),
            destroy: mockDestroy,
        });

        const {unmount} = render(
            <PDFView
                sourceURL="blob:https://new.expensify.com/slow.pdf"
                onLoadComplete={jest.fn()}
                onPDFPageCount={onPDFPageCount}
            />,
        );

        unmount();
        expect(mockDestroy).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveDoc({numPages: 6});
            await Promise.resolve();
        });

        expect(onPDFPageCount).not.toHaveBeenCalled();
    });
});
