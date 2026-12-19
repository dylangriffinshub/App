/** Checks how the web statement page loads the statement into its iframe, and that it only follows links that the statement page inside that iframe sends. */
import {fireEvent, render, screen} from '@testing-library/react-native';

import type * as WebWalletStatementModal from '@components/WalletStatementModal';
import postToFrame from '@components/WalletStatementModal/postToFrame.web';
import handleWalletStatementNavigation from '@components/WalletStatementModal/walletNavigationUtils';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Session} from '@src/types/onyx';

import type * as ReactNavigation from '@react-navigation/native';

import React from 'react';
import {View as MockView} from 'react-native';

const {default: WalletStatementModal} = jest.requireActual<typeof WebWalletStatementModal>('../../src/components/WalletStatementModal/index.web.tsx');

const mockSessionKey = ONYXKEYS.SESSION;
let mockSession: Session | undefined;
let mockIsFocused = true;

jest.mock('@react-navigation/native', () => ({
    ...jest.requireActual<typeof ReactNavigation>('@react-navigation/native'),
    useIsFocused: () => mockIsFocused,
}));
jest.mock('@components/WalletStatementModal/walletNavigationUtils', () => jest.fn());
jest.mock('@components/WalletStatementModal/postToFrame.web', () => jest.fn());
jest.mock('@components/ActivityIndicator', () => () => <MockView testID="statement-loading-indicator" />);
jest.mock('@hooks/useOnyx', () => (key: string) => [key === mockSessionKey ? mockSession : undefined, {status: 'loaded'}]);
jest.mock('@hooks/usePersonalDetails', () => ({usePersonalDetailsByIDs: () => [undefined, {status: 'loaded'}]}));
jest.mock('@hooks/useDelegateAccountID', () => () => undefined);
jest.mock('@hooks/useThemeStyles', () => () => ({flex1: {}, fullScreenLoading: {}}));

const AUTH_TOKEN = 'SESSION_AUTH_TOKEN';
const STATEMENT_PAGE_URL = 'https://www.expensify.com/statement.php?period=202610';
const STATEMENT_PAGE_ORIGIN = 'https://www.expensify.com';
const OTHER_SITE_ORIGIN = 'https://attacker.example';
const PAY_SOMEONE_MESSAGE = {type: CONST.WALLET.WEB_MESSAGE_TYPE.STATEMENT, url: `https://new.expensify.com/${CONST.WALLET.STATEMENT_ACTIONS.PAY_SOMEONE}`};

function createFrame(): HTMLIFrameElement {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    return frame;
}

function postMessageToApp(origin: string, source: Window | null) {
    window.dispatchEvent(new MessageEvent('message', {data: PAY_SOMEONE_MESSAGE, origin, source}));
}

function findIframe() {
    return screen.UNSAFE_root.find((node) => node.type === 'iframe');
}

describe('WalletStatementModal on web', () => {
    let statementFrame: HTMLIFrameElement;
    let otherFrame: HTMLIFrameElement;

    function renderModal() {
        const renderResult = render(<WalletStatementModal statementPageURL={STATEMENT_PAGE_URL} />, {createNodeMock: (element) => (element.type === 'iframe' ? statementFrame : null)});

        // The test renderer never loads the iframe, so fire the load event the browser fires when the iframe finishes loading a document.
        fireEvent(findIframe(), 'load');
        return renderResult;
    }

    beforeEach(() => {
        mockSession = {authToken: AUTH_TOKEN, accountID: 1};
        mockIsFocused = true;
        statementFrame = createFrame();
        otherFrame = createFrame();
    });

    afterEach(() => {
        document.body.innerHTML = '';
        jest.clearAllMocks();
    });

    it('requests the statement page with the auth token in a POST body instead of the iframe URL', () => {
        // Given a signed-in user
        // When they open the statement page
        renderModal();

        // Then the statement page is requested into the iframe with the token in the request body
        const iframe = findIframe();
        expect(postToFrame).toHaveBeenCalledTimes(1);
        expect(postToFrame).toHaveBeenCalledWith(STATEMENT_PAGE_URL, iframe.props.name, {authToken: AUTH_TOKEN});

        // And no iframe attribute holds the token, because telemetry, session replays and request logs record the iframe URL
        expect(Object.values(iframe.props)).not.toContainEqual(expect.stringContaining(AUTH_TOKEN));
    });

    it('keeps the loading indicator when the iframe loads before the statement page is requested', () => {
        // Given the statement page has not been requested yet, as when the browser inserts the iframe with its blank initial document
        mockSession = undefined;

        // When the iframe fires its load event for that blank document
        renderModal();

        // Then the loading indicator stays, because the statement has not loaded
        expect(postToFrame).not.toHaveBeenCalled();
        expect(screen.getByTestId('statement-loading-indicator')).toBeOnTheScreen();
    });

    it('hides the loading indicator once the requested statement page loads', () => {
        // Given the statement page was requested into the iframe
        // When the iframe finishes loading it
        renderModal();

        // Then the statement replaces the loading indicator
        expect(screen.queryByTestId('statement-loading-indicator')).not.toBeOnTheScreen();
    });

    it('follows a link that the statement page in the iframe sends', () => {
        // Given the statement page is open inside the iframe
        renderModal();

        // When the statement page tells the app that the user clicked "Pay someone"
        postMessageToApp(STATEMENT_PAGE_ORIGIN, statementFrame.contentWindow);

        // Then the app handles that link
        expect(handleWalletStatementNavigation).toHaveBeenCalledTimes(1);
        expect(jest.mocked(handleWalletStatementNavigation).mock.calls.at(0)?.slice(-2)).toEqual([PAY_SOMEONE_MESSAGE.type, PAY_SOMEONE_MESSAGE.url]);
    });

    it('ignores a message from a page on another site', () => {
        // Given a page on another site holds a reference to the app window
        renderModal();

        // When that page posts the same message that the statement page sends
        postMessageToApp(OTHER_SITE_ORIGIN, otherFrame.contentWindow);

        // Then the app ignores it, because only the statement page may move the user to another screen
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();
    });

    it('ignores a message with the statement page origin from a window other than the iframe', () => {
        // Given another window that loads a page from the same origin as the statement page
        renderModal();

        // When that window posts a message to the app
        postMessageToApp(STATEMENT_PAGE_ORIGIN, otherFrame.contentWindow);

        // Then the app ignores it, because the message did not come from the iframe the app shows
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();
    });

    it('ignores a message from the iframe when it shows a page from another origin', () => {
        // Given the iframe has moved away from the statement page to a page on another site
        renderModal();

        // When the page now in the iframe posts a message to the app
        postMessageToApp(OTHER_SITE_ORIGIN, statementFrame.contentWindow);

        // Then the app ignores it, because only the statement page may move the user to another screen
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();
    });

    it('stops listening for messages once the statement page closes', () => {
        // Given the user opened the statement page and then closed it
        const {unmount} = renderModal();
        unmount();

        // When a message that would otherwise be valid arrives
        postMessageToApp(STATEMENT_PAGE_ORIGIN, statementFrame.contentWindow);

        // Then the app ignores it, because a closed statement page should not move the user to another screen
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();
    });

    it('ignores a message sent while the statement screen is covered by another screen', () => {
        // Given another modal screen such as Pay someone or Choose recipient is open on top of the statement page
        mockIsFocused = false;
        renderModal();

        // When a delayed or duplicate message arrives from the statement iframe
        postMessageToApp(STATEMENT_PAGE_ORIGIN, statementFrame.contentWindow);

        // Then the app ignores it so it cannot push a second flow on top
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();
    });

    it('handles messages again once the statement screen regains focus', () => {
        // Given the statement page is initially covered and then revealed again after navigating back
        mockIsFocused = false;
        const {rerender} = renderModal();
        postMessageToApp(STATEMENT_PAGE_ORIGIN, statementFrame.contentWindow);
        expect(handleWalletStatementNavigation).not.toHaveBeenCalled();

        // When the statement screen regains focus and the user taps Pay someone again
        mockIsFocused = true;
        rerender(<WalletStatementModal statementPageURL={STATEMENT_PAGE_URL} />);
        postMessageToApp(STATEMENT_PAGE_ORIGIN, statementFrame.contentWindow);

        // Then the app handles the navigation once
        expect(handleWalletStatementNavigation).toHaveBeenCalledTimes(1);
    });
});
