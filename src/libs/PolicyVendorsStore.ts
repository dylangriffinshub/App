import ONYXKEYS from '@src/ONYXKEYS';
import type {PolicyVendors} from '@src/types/onyx';

import type {OnyxCollection, OnyxEntry} from 'react-native-onyx';

import Onyx from 'react-native-onyx';

let allPolicyVendors: OnyxCollection<PolicyVendors>;

// Use connectWithoutView because policy vendors are read inside non-React actions to compute optimistic INACTIVE_VENDOR violations.
Onyx.connectWithoutView({
    key: ONYXKEYS.COLLECTION.POLICY_VENDORS,
    callback: (value) => {
        allPolicyVendors = value;
    },
});

function getPolicyVendors(policyID: string | undefined): OnyxEntry<PolicyVendors> {
    if (!policyID) {
        return undefined;
    }
    return allPolicyVendors?.[`${ONYXKEYS.COLLECTION.POLICY_VENDORS}${policyID}`];
}

// eslint-disable-next-line import/prefer-default-export
export {getPolicyVendors};
