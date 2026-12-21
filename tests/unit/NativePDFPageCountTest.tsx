import {act, render} from '@testing-library/react-native';

import PDFView from '@components/PDFView/index.native';

import type {PdfProps} from 'react-native-pdf';

import React from 'react';

let mockLatestOnLoadComplete: PdfProps['onLoadComplete'];

jest.mock('react-native-pdf', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    return function MockPDF({onLoadComplete}: PdfProps) {
        mockLatestOnLoadComplete = onLoadComplete;
        return ReactModule.createElement('PDF', {testID: 'pdf'});
    };
});

jest.mock('@components/KeyboardAvoidingView', () => () => null);
jest.mock('@components/LoadingIndicator', () => () => null);
jest.mock('@components/Pressable/PressableWithoutFeedback', () => () => null);
jest.mock('@components/PDFView/PDFPasswordForm', () => () => null);
jest.mock('@hooks/useKeyboardState', () => ({__esModule: true, default: () => ({isKeyboardShown: false})}));
jest.mock('@hooks/useLocalize', () => ({__esModule: true, default: () => ({translate: (key: string) => key})}));
jest.mock('@hooks/useOnyx', () => ({__esModule: true, default: () => [undefined]}));
jest.mock('@hooks/useResponsiveLayout', () => ({__esModule: true, default: () => ({shouldUseNarrowLayout: true})}));
jest.mock('@hooks/useSafeAreaPaddings', () => ({__esModule: true, default: () => ({insets: {top: 0, bottom: 0, left: 0, right: 0}})}));
jest.mock('@hooks/useStyleUtils', () => ({__esModule: true, default: () => ({getPDFViewStyle: () => ({})})}));
jest.mock('@hooks/useThemeStyles', () => ({__esModule: true, default: () => ({})}));
jest.mock('@hooks/useWindowDimensions', () => ({__esModule: true, default: () => ({windowWidth: 400, windowHeight: 800})}));
jest.mock('@libs/openTravelDotLink', () => ({openTravelDotLink: jest.fn()}));
jest.mock('@libs/shouldEnableAttachmentModalKeyboardAvoidance', () => ({__esModule: true, default: jest.fn(() => true)}));

describe('native PDFView page count reporting', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockLatestOnLoadComplete = undefined;
    });

    it('reports the loaded PDF page count via onPDFPageCount while preserving onLoadComplete', () => {
        const onLoadComplete = jest.fn();
        const onPDFPageCount = jest.fn();

        render(
            <PDFView
                sourceURL="file:///receipts/multi.pdf"
                onLoadComplete={onLoadComplete}
                onPDFPageCount={onPDFPageCount}
            />,
        );

        act(() => mockLatestOnLoadComplete?.(3, '/cache/multi.pdf', {width: 612, height: 792}));

        expect(onLoadComplete).toHaveBeenCalledWith('/cache/multi.pdf');
        expect(onPDFPageCount).toHaveBeenCalledWith(3);
    });
});
