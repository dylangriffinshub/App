import useCardFeedErrors from '@hooks/useCardFeedErrors';
import useCurrentUserPersonalDetails from '@hooks/useCurrentUserPersonalDetails';
import useLocalize from '@hooks/useLocalize';
import useOnyx from '@hooks/useOnyx';

import {updateSelectedFeed} from '@libs/actions/Card';
import getNonEmptyStringOnyxID from '@libs/getNonEmptyStringOnyxID';
import Navigation from '@libs/Navigation/Navigation';
import {getPendingCorporateCardBlockState} from '@libs/TransactionUtils';
import type {PendingCorporateCardBlockContext} from '@libs/TransactionUtils';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import ROUTES from '@src/ROUTES';

import {statementCardIDSelector} from '@selectors/ReportNameValuePairs';
import React from 'react';

import Text from './Text';
import TextLink from './TextLink';

const COMPANY_CARDS_LINK_PLACEHOLDER = '__COMPANY_CARDS_LINK__';

type PendingCorporateCardBlockPromptProps = PendingCorporateCardBlockContext & {
    shouldShowMarkAsDoneCopy?: boolean;
    onCompanyCardsPress?: () => void;
};

/**
 * Renders actionable guidance when pending corporate-liability card transactions block submission of an automatic
 * statement report. Reads live card-feed and workspace permission state only while the modal is open, keeping Search
 * list rows free of per-row subscriptions.
 */
function PendingCorporateCardBlockPrompt({transactions, reportID, statementCardID, shouldShowMarkAsDoneCopy = false, onCompanyCardsPress}: PendingCorporateCardBlockPromptProps) {
    const {translate} = useLocalize();
    const {login: currentUserLogin} = useCurrentUserPersonalDetails();
    const cardFeedErrors = useCardFeedErrors();
    const [cardList] = useOnyx(ONYXKEYS.CARD_LIST);
    const [allCardFeeds] = useOnyx(ONYXKEYS.COLLECTION.SHARED_NVP_PRIVATE_DOMAIN_MEMBER);
    const [policies] = useOnyx(ONYXKEYS.COLLECTION.POLICY);
    const [reportStatementCardID] = useOnyx(`${ONYXKEYS.COLLECTION.REPORT_NAME_VALUE_PAIRS}${getNonEmptyStringOnyxID(reportID)}`, {
        selector: statementCardIDSelector,
    });

    const {isCardDisconnected, canManageFeed, affectedFeed, companyCardsPolicyID} = getPendingCorporateCardBlockState({
        transactions,
        cardFeedErrors,
        statementCardID: statementCardID ?? reportStatementCardID,
        cardList,
        allCardFeeds,
        policies,
        currentUserLogin,
    });

    if (!isCardDisconnected) {
        return <Text>{translate(shouldShowMarkAsDoneCopy ? 'iou.error.pendingCardBlockedDone' : 'iou.error.pendingCardBlocked')}</Text>;
    }

    if (!canManageFeed || !companyCardsPolicyID || !affectedFeed) {
        return <Text>{translate(shouldShowMarkAsDoneCopy ? 'iou.error.pendingCardBrokenDone' : 'iou.error.pendingCardBroken')}</Text>;
    }

    const template = translate(shouldShowMarkAsDoneCopy ? 'iou.error.pendingCardBrokenAdminDone' : 'iou.error.pendingCardBrokenAdmin', COMPANY_CARDS_LINK_PLACEHOLDER);
    const placeholderIndex = template.indexOf(COMPANY_CARDS_LINK_PLACEHOLDER);
    const beforeLink = placeholderIndex >= 0 ? template.slice(0, placeholderIndex) : template;
    const afterLink = placeholderIndex >= 0 ? template.slice(placeholderIndex + COMPANY_CARDS_LINK_PLACEHOLDER.length) : '';

    const handleOpenCompanyCards = () => {
        // Company cards reads lastSelectedFeed on mount, so select the affected feed before navigating there.
        updateSelectedFeed(affectedFeed, companyCardsPolicyID);
        onCompanyCardsPress?.();
        Navigation.navigate(ROUTES.WORKSPACE_COMPANY_CARDS.getRoute(companyCardsPolicyID));
    };

    return (
        <Text>
            {beforeLink}
            <TextLink
                onPress={handleOpenCompanyCards}
                sentryLabel={CONST.SENTRY_LABEL.CONFIRM_CONTENT.PENDING_CORPORATE_CARD_COMPANY_CARDS_LINK}
            >
                {translate('workspace.common.companyCards')}
            </TextLink>
            {afterLink}
        </Text>
    );
}

export default PendingCorporateCardBlockPrompt;
