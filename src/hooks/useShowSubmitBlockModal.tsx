import PendingCorporateCardBlockPrompt from '@components/PendingCorporateCardBlockPrompt';

import {showSubmitBlockModal as showStaticSubmitBlockModal} from '@libs/TransactionUtils';
import type {PendingCorporateCardBlockContext, SubmitBlockReason} from '@libs/TransactionUtils';

import CONST from '@src/CONST';

import React from 'react';

import useConfirmModal from './useConfirmModal';
import useLocalize from './useLocalize';

/**
 * Return a handler that opens the confirm modal for any Submit block reason returned by getSubmitBlockReason,
 * rendering live card-connection guidance when pending corporate-liability card transactions block a statement report.
 */
function useShowSubmitBlockModal(shouldShowMarkAsDoneCopy = false) {
    const {showConfirmModal, closeModal} = useConfirmModal();
    const {translate} = useLocalize();

    return (submitBlockReason: SubmitBlockReason, pendingCorporateCardContext?: PendingCorporateCardBlockContext) => {
        if (submitBlockReason === CONST.REPORT.SUBMIT_BLOCK_REASON.PENDING_CORPORATE_CARD_ON_STATEMENT && pendingCorporateCardContext) {
            showConfirmModal({
                title: translate(shouldShowMarkAsDoneCopy ? 'iou.error.unableToMarkAsDone' : 'iou.error.unableToSubmitReport'),
                prompt: (
                    <PendingCorporateCardBlockPrompt
                        transactions={pendingCorporateCardContext.transactions}
                        reportID={pendingCorporateCardContext.reportID}
                        statementCardID={pendingCorporateCardContext.statementCardID}
                        shouldShowMarkAsDoneCopy={shouldShowMarkAsDoneCopy}
                        onCompanyCardsPress={closeModal}
                    />
                ),
                confirmText: translate('common.buttonConfirm'),
                shouldShowCancelButton: false,
            });
            return;
        }

        showStaticSubmitBlockModal(submitBlockReason, showConfirmModal, translate, shouldShowMarkAsDoneCopy);
    };
}

export default useShowSubmitBlockModal;
