import {fireEvent, render, screen} from '@testing-library/react-native';

import {LocaleContextProvider} from '@components/LocaleContextProvider';
import PendingCorporateCardBlockPrompt from '@components/PendingCorporateCardBlockPrompt';

import {updateSelectedFeed} from '@libs/actions/Card';
import Navigation from '@libs/Navigation/Navigation';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import ROUTES from '@src/ROUTES';
import type {Card, CardFeeds, CardList, Policy, Transaction} from '@src/types/onyx';
import type {CardFeedErrors} from '@src/types/onyx/DerivedValues';

import React from 'react';
import Onyx from 'react-native-onyx';

import createMock from '../../utils/createMock';
import waitForBatchedUpdates from '../../utils/waitForBatchedUpdates';

jest.mock('@libs/actions/Card', () => ({
    updateSelectedFeed: jest.fn(),
}));

jest.mock('@libs/Navigation/Navigation', () => ({
    navigate: jest.fn(),
}));

const DOMAIN_ID = 999;
const CARD_ID = 4321;
const POLICY_A_ID = 'POL_A';
const POLICY_B_ID = 'POL_B';
const FEED_BANK = CONST.COMPANY_CARD.FEED_BANK_NAME.CHASE;
const AFFECTED_FEED = `${FEED_BANK}#${DOMAIN_ID}` as const;

const pendingCorporateTransaction = createMock<Transaction>({
    transactionID: 'tx_pending',
    managedCard: true,
    status: CONST.TRANSACTION.STATUS.PENDING,
    cardID: CARD_ID,
    comment: {liabilityType: CONST.TRANSACTION.LIABILITY_TYPE.RESTRICT},
});

const brokenCard = createMock<Card>({
    cardID: CARD_ID,
    bank: FEED_BANK,
    fundID: String(DOMAIN_ID),
    lastScrapeResult: 438,
});

const emptyCardFeedErrors = createMock<CardFeedErrors>({
    cardFeedErrors: {},
    cardsWithBrokenFeedConnection: {},
});

const brokenCardFeedErrors = createMock<CardFeedErrors>({
    cardFeedErrors: {},
    cardsWithBrokenFeedConnection: {[String(CARD_ID)]: brokenCard},
});

function renderPrompt(props?: Partial<React.ComponentProps<typeof PendingCorporateCardBlockPrompt>>) {
    return render(
        <LocaleContextProvider>
            <PendingCorporateCardBlockPrompt
                transactions={[pendingCorporateTransaction]}
                reportID="report1"
                {...props}
            />
        </LocaleContextProvider>,
    );
}

describe('PendingCorporateCardBlockPrompt', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        jest.clearAllMocks();
        await Onyx.clear();
        await Onyx.merge(ONYXKEYS.SESSION, {email: 'submitter@example.com', accountID: 1});
        await Onyx.merge(ONYXKEYS.DERIVED.CARD_FEED_ERRORS, emptyCardFeedErrors);
    });

    it('renders the connected guidance copy and mark-as-done variant', async () => {
        renderPrompt();
        await waitForBatchedUpdates();
        expect(screen.getByText('Wait for pending card transactions to post, then submit the report again.')).toBeTruthy();

        renderPrompt({shouldShowMarkAsDoneCopy: true});
        await waitForBatchedUpdates();
        expect(screen.getByText('Wait for pending card transactions to post, then mark the report as done again.')).toBeTruthy();
    });

    it('renders the disconnected non-admin guidance when submitter cannot manage the feed', async () => {
        await Onyx.merge(ONYXKEYS.DERIVED.CARD_FEED_ERRORS, brokenCardFeedErrors);
        await Onyx.merge(
            `${ONYXKEYS.COLLECTION.POLICY}${POLICY_A_ID}`,
            createMock<Policy>({
                id: POLICY_A_ID,
                type: CONST.POLICY.TYPE.CORPORATE,
                policyAccountID: DOMAIN_ID,
                areCompanyCardsEnabled: true,
                role: CONST.POLICY.ROLE.USER,
            }),
        );

        renderPrompt();
        await waitForBatchedUpdates();

        expect(screen.getByText('Ask a workspace admin to fix the card connection so pending transactions can update before you resubmit.')).toBeTruthy();
        expect(screen.queryByText('Company cards')).toBeNull();
    });

    it('links admins to the feed workspace on Company cards and closes the modal', async () => {
        const onCompanyCardsPress = jest.fn();
        await Onyx.merge(ONYXKEYS.DERIVED.CARD_FEED_ERRORS, brokenCardFeedErrors);
        await Onyx.merge(ONYXKEYS.CARD_LIST, createMock<CardList>({[String(CARD_ID)]: brokenCard}));
        await Onyx.merge(
            `${ONYXKEYS.COLLECTION.SHARED_NVP_PRIVATE_DOMAIN_MEMBER}${DOMAIN_ID}`,
            createMock<CardFeeds>({
                settings: {
                    companyCards: {
                        [FEED_BANK]: {
                            linkedPolicyIDs: [POLICY_B_ID],
                        },
                    },
                },
            }),
        );
        await Onyx.merge(
            `${ONYXKEYS.COLLECTION.POLICY}${POLICY_A_ID}`,
            createMock<Policy>({
                id: POLICY_A_ID,
                type: CONST.POLICY.TYPE.CORPORATE,
                policyAccountID: 111,
                areCompanyCardsEnabled: true,
                role: CONST.POLICY.ROLE.ADMIN,
            }),
        );
        await Onyx.merge(
            `${ONYXKEYS.COLLECTION.POLICY}${POLICY_B_ID}`,
            createMock<Policy>({
                id: POLICY_B_ID,
                type: CONST.POLICY.TYPE.CORPORATE,
                policyAccountID: 222,
                areCompanyCardsEnabled: true,
                role: CONST.POLICY.ROLE.CARD_ADMIN,
            }),
        );

        renderPrompt({onCompanyCardsPress});
        await waitForBatchedUpdates();

        const link = screen.getByText('Company cards');
        expect(screen.getByText('Fix the card connection in Company cards so pending transactions can update before you resubmit.')).toBeTruthy();

        fireEvent.press(link, {preventDefault: jest.fn()});

        expect(updateSelectedFeed).toHaveBeenCalledWith(AFFECTED_FEED, POLICY_B_ID);
        expect(onCompanyCardsPress).toHaveBeenCalledTimes(1);
        expect(Navigation.navigate).toHaveBeenCalledWith(ROUTES.WORKSPACE_COMPANY_CARDS.getRoute(POLICY_B_ID));
    });
});
