import {act, render} from '@testing-library/react-native';

import Navigation from '@navigation/Navigation';

import PersonalCardUpgradePage from '@pages/settings/Wallet/PersonalCards/upgrade/PersonalCardUpgradePage';
import UpgradeConfirmation from '@pages/settings/Wallet/PersonalCards/upgrade/UpgradeConfirmation';
import UpgradeIntro from '@pages/settings/Wallet/PersonalCards/upgrade/UpgradeIntro';

import {createWorkspace} from '@userActions/Policy/Policy';
import {createDraftInitialWorkspace, generatePolicyID} from '@userActions/Policy/PolicyDraft';

import ROUTES from '@src/ROUTES';

import React from 'react';

jest.mock('@components/Header/composed/HeaderWithBackButtonAndTitle', () => () => null);
jest.mock(
    '@components/ScreenWrapper',
    () =>
        ({children}: {children: React.ReactNode}) =>
            children,
);
jest.mock(
    '@components/ScrollView',
    () =>
        ({children}: {children: React.ReactNode}) =>
            children,
);
jest.mock('@hooks/useActivePolicy', () => () => undefined);
jest.mock('@hooks/useCurrentUserPersonalDetails', () => () => ({accountID: 1, email: 'luca@test.com', displayName: 'Luca', localCurrencyCode: 'USD'}));
jest.mock('@hooks/useDelegateAccountID', () => () => undefined);
jest.mock('@hooks/useHasActiveAdminPolicies', () => () => false);
jest.mock('@hooks/useHasOwnedPaidPolicy', () => () => false);
jest.mock('@hooks/useLastWorkspaceNumber', () => () => 3);
jest.mock('@hooks/useLocalize', () => () => ({translate: (key: string) => key}));
jest.mock('@hooks/useNetwork', () => () => ({isOffline: false}));
jest.mock('@hooks/useOnyx', () => () => [undefined]);
jest.mock('@navigation/Navigation', () => ({
    __esModule: true,
    default: {
        navigate: jest.fn(),
        closeRHPFlow: jest.fn(),
        goBack: jest.fn(),
        isNavigationReady: jest.fn(() => Promise.resolve()),
        getActiveRoute: jest.fn(() => ''),
    },
}));
jest.mock('@userActions/Policy/Policy', () => ({
    createWorkspace: jest.fn(),
}));
jest.mock('@userActions/Policy/PolicyDraft', () => {
    let sequence = 0;
    return {
        createDraftInitialWorkspace: jest.fn(),
        generateDefaultWorkspaceName: jest.fn(() => "Luca's Workspace 4"),
        generatePolicyID: jest.fn(() => {
            sequence += 1;
            return `policy-${sequence}`;
        }),
    };
});
jest.mock('@pages/settings/Wallet/PersonalCards/upgrade/UpgradeIntro', () => jest.fn(() => null));
jest.mock('@pages/settings/Wallet/PersonalCards/upgrade/UpgradeConfirmation', () => jest.fn(() => null));

function getLatestIntroProps() {
    const props = jest.mocked(UpgradeIntro).mock.calls.at(-1)?.[0];
    if (!props) {
        throw new Error('Expected UpgradeIntro to have rendered');
    }
    return props;
}

function getLatestConfirmationProps() {
    const props = jest.mocked(UpgradeConfirmation).mock.calls.at(-1)?.[0];
    if (!props) {
        throw new Error('Expected UpgradeConfirmation to have rendered');
    }
    return props;
}

describe('PersonalCardUpgradePage', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('generates a fresh policyID for each creation flow and routes Add company card to that ID', () => {
        const firstRender = render(<PersonalCardUpgradePage />);
        act(() => {
            getLatestIntroProps().onUpgrade();
        });

        const firstDraftID = jest.mocked(createDraftInitialWorkspace).mock.calls.at(0)?.[0].policyID;
        const firstWorkspaceID = jest.mocked(createWorkspace).mock.calls.at(0)?.[0].policyID;

        expect(firstWorkspaceID).toBe(firstDraftID);
        if (!firstWorkspaceID) {
            throw new Error('Expected first workspace policyID');
        }

        getLatestConfirmationProps().addCompanyCard();
        expect(Navigation.closeRHPFlow).toHaveBeenCalledTimes(1);
        expect(Navigation.navigate).toHaveBeenCalledWith(ROUTES.WORKSPACE_COMPANY_CARDS.getRoute(firstWorkspaceID));

        firstRender.unmount();
        jest.clearAllMocks();

        render(<PersonalCardUpgradePage />);
        act(() => {
            getLatestIntroProps().onUpgrade();
        });

        const secondDraftID = jest.mocked(createDraftInitialWorkspace).mock.calls.at(0)?.[0].policyID;
        const secondWorkspaceID = jest.mocked(createWorkspace).mock.calls.at(0)?.[0].policyID;

        expect(secondWorkspaceID).toBe(secondDraftID);
        if (!secondWorkspaceID) {
            throw new Error('Expected second workspace policyID');
        }
        expect(secondWorkspaceID).not.toBe(firstWorkspaceID);

        getLatestConfirmationProps().addCompanyCard();
        expect(Navigation.navigate).toHaveBeenCalledWith(ROUTES.WORKSPACE_COMPANY_CARDS.getRoute(secondWorkspaceID));
    });

    it('prevents duplicate workspace creation when Create workspace is pressed twice before re-render', () => {
        render(<PersonalCardUpgradePage />);
        const {onUpgrade} = getLatestIntroProps();

        act(() => {
            onUpgrade();
            onUpgrade();
        });

        expect(createDraftInitialWorkspace).toHaveBeenCalledTimes(1);
        expect(createWorkspace).toHaveBeenCalledTimes(1);
        expect(generatePolicyID).toHaveBeenCalledTimes(1);
    });
});
