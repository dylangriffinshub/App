import {isReceiptError} from '@libs/ErrorUtils';

import type {OnyxInputOrEntry, Transaction} from '@src/types/onyx';

/**
 * Checks to see if a transaction contains a receipt error.
 */
function hasReceiptError(transaction: OnyxInputOrEntry<Transaction>): boolean {
    const errors = transaction?.errorFields?.route ?? transaction?.errorFields?.waypoints ?? transaction?.errors;
    return Object.values(errors ?? {}).some(isReceiptError);
}

export default hasReceiptError;
