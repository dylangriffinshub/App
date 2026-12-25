import {act, fireEvent, render, screen} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import type {OnfidoData, OnfidoProps} from '@components/Onfido/types';
import OnyxListItemProvider from '@components/OnyxListItemProvider';

import * as API from '@libs/API';
import {WRITE_COMMANDS} from '@libs/API/types';
import Navigation from '@libs/Navigation/Navigation';
import type {PlatformStackScreenProps} from '@libs/Navigation/PlatformStackNavigation/types';
import type {SettingsNavigatorParamList} from '@libs/Navigation/types';

import OnfidoStep from '@pages/EnablePayments/Pay/Onfido/OnfidoStep';
import EnablePaymentsPage from '@pages/EnablePayments/Wallet/EnablePayments';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import ROUTES from '@src/ROUTES';
import SCREENS from '@src/SCREENS';
import type {BankAccount, WalletOnfido} from '@src/types/onyx';
import type {OnyxData} from '@src/types/onyx/Request';

import type {useEffect} from 'react';
import type {OnyxKey} from 'react-native-onyx';

import React from 'react';
import Onyx from 'react-native-onyx';

import createMock from '../utils/createMock';
import getOnyxValue from '../utils/getOnyxValue';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

let latestOnfidoSuccess: OnfidoProps['onSuccess'] | undefined;
const mockOnfidoMount = jest.fn<void, [string]>();
const mockCaptureOnSuccess = (onSuccess: OnfidoProps['onSuccess']) => {
    latestOnfidoSuccess = onSuccess;
};

jest.mock('@components/Onfido', () => {
    const ReactActual = jest.requireActual<{useEffect: typeof useEffect}>('react');
    function MockOnfido(props: OnfidoProps) {
        ReactActual.useEffect(() => {
            mockCaptureOnSuccess(props.onSuccess);
        }, [props.onSuccess]);
        ReactActual.useEffect(() => {
            // Mirror Onfido/index.native.tsx, which starts EntrustIdv once per mount in useEffect([], ...).
            mockOnfidoMount(props.sdkToken);
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);
        return null;
    }
    return {
        __esModule: true,
        default: MockOnfido,
    };
});
jest.mock('@libs/API', () => ({
    read: jest.fn(),
    write: jest.fn(),
}));
jest.mock('@libs/Navigation/Navigation', () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
}));
jest.mock('@pages/EnablePayments/Wallet/AddBankAccount/AddBankAccount', () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock('@pages/EnablePayments/Wallet/PersonalInfo/PersonalInfo', () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock('@pages/EnablePayments/Wallet/FeesAndTerms/FeesAndTerms', () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock(
    '@components/ScreenWrapper',
    () =>
        ({children}: {children: React.ReactNode}) =>
            children,
);
jest.mock('@components/Header/composed/HeaderWithBackButtonAndTitle', () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock('@components/InteractiveStepSubHeader', () => ({
    __esModule: true,
    default: () => null,
}));
jest.mock('@components/BlockingViews/FullPageOfflineBlockingView', () => ({
    __esModule: true,
    default: ({children}: {children: React.ReactNode}) => children,
}));

const SDK_TOKEN = 'consumed-sdk-token';
const ONFIDO_USER_ID = 'onfido-user-123';
const ONFIDO_RESULT: OnfidoData = {
    document: {front: {id: 'front-id'}},
    face: {id: 'face-id', variant: CONST.ONFIDO.NATIVE_FACE_VARIANT.VIDEO},
};
const VALID_US_BANK_ACCOUNT = createMock<BankAccount>({
    accountData: {
        state: CONST.BANK_ACCOUNT.STATE.OPEN,
        type: CONST.BANK_ACCOUNT.TYPE.PERSONAL,
        additionalData: {country: CONST.COUNTRY.US},
    },
});
const READY_WALLET_ONFIDO: WalletOnfido = {
    applicantID: ONFIDO_USER_ID,
    sdkToken: SDK_TOKEN,
    hasAcceptedPrivacyPolicy: true,
    isLoading: false,
};

function renderWithProviders(ui: React.ReactElement) {
    return render(<ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>{ui}</ComposeProviders>);
}

function getLatestVerifyIdentityOnyxData(): OnyxData<OnyxKey> {
    const call = jest.mocked(API.write).mock.calls.find(([command]) => command === WRITE_COMMANDS.VERIFY_IDENTITY);
    if (!call?.[2]) {
        throw new Error('Expected API.write to be called with VERIFY_IDENTITY and onyxData');
    }
    return call[2];
}

describe('EnablePayments VerifyIdentity completion', () => {
    beforeAll(() => Onyx.init({keys: ONYXKEYS}));

    beforeEach(async () => {
        jest.clearAllMocks();
        latestOnfidoSuccess = undefined;
        await Onyx.clear();
        await Onyx.multiSet({
            [ONYXKEYS.BANK_ACCOUNT_LIST]: {bankAccountOne: VALID_US_BANK_ACCOUNT},
            [ONYXKEYS.RAM_ONLY_HAS_FRESH_WALLET_DATA]: true,
            [ONYXKEYS.USER_WALLET]: {currentStep: CONST.WALLET.STEP.ONFIDO},
            [ONYXKEYS.RAM_ONLY_WALLET_ONFIDO]: READY_WALLET_ONFIDO,
        });
    });

    it('does not remount Onfido with the consumed token after VERIFY_IDENTITY advances to FEES_AND_TERMS', async () => {
        // Given the user is on the Settings > Wallet Verify identity route with an active Onfido session
        const routeProps = createMock<PlatformStackScreenProps<SettingsNavigatorParamList, typeof SCREENS.SETTINGS.WALLET.ENABLE_PAYMENTS>>({
            route: {
                key: 'enable-payments',
                name: SCREENS.SETTINGS.WALLET.ENABLE_PAYMENTS,
                params: {page: CONST.ENABLE_PAYMENTS.PAGE_NAMES.VERIFY_IDENTITY},
            },
        });
        renderWithProviders(<EnablePaymentsPage {...routeProps} />);
        await waitForBatchedUpdatesWithAct();

        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);
        expect(mockOnfidoMount).toHaveBeenLastCalledWith(SDK_TOKEN);

        // When the SDK completes and VERIFY_IDENTITY applies optimisticData, then server onyxData, then successData
        // (while the route param is still VERIFY_IDENTITY until EnablePayments' redirect effect finishes)
        await act(async () => {
            latestOnfidoSuccess?.(ONFIDO_RESULT);
            await waitForBatchedUpdatesWithAct();
        });

        const onyxData = getLatestVerifyIdentityOnyxData();
        await act(async () => {
            await Onyx.update(onyxData.optimisticData ?? []);
            await waitForBatchedUpdatesWithAct();
        });
        await act(async () => {
            await Onyx.update([
                {
                    onyxMethod: Onyx.METHOD.MERGE,
                    key: ONYXKEYS.USER_WALLET,
                    value: {currentStep: CONST.WALLET.STEP.TERMS},
                },
            ]);
            await Onyx.update(onyxData.successData ?? []);
            await waitForBatchedUpdatesWithAct();
        });

        // Then Onfido is never relaunched with the consumed token, the session state is cleared, and EnablePayments redirects to Fees and terms
        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);
        const storedWalletOnfido = await getOnyxValue(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO);
        expect(storedWalletOnfido?.hasAcceptedPrivacyPolicy).toBe(false);
        expect(storedWalletOnfido?.sdkToken).toBeUndefined();
        expect(storedWalletOnfido?.applicantID).toBeUndefined();
        expect(storedWalletOnfido?.isLoading).toBe(false);
        expect(Navigation.navigate).toHaveBeenCalledWith(ROUTES.SETTINGS_ENABLE_PAYMENTS.getRoute({page: CONST.ENABLE_PAYMENTS.PAGE_NAMES.FEES_AND_TERMS}), {forceReplace: true});
    });

    it('clears the consumed token on Pay OnfidoStep success without wiping server fixableErrors', async () => {
        // Given the pay-flow OnfidoStep has started a token request and mounted Onfido
        await Onyx.set(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO, {isLoading: false});
        renderWithProviders(<OnfidoStep />);
        await waitForBatchedUpdatesWithAct();

        fireEvent.press(screen.getByText('Continue'));
        await act(async () => {
            await Onyx.set(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO, {isLoading: true});
            await waitForBatchedUpdatesWithAct();
        });
        await act(async () => {
            await Onyx.set(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO, READY_WALLET_ONFIDO);
            await waitForBatchedUpdatesWithAct();
        });
        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);

        // When VERIFY_IDENTITY succeeds while keeping currentStep on ONFIDO and returning fixableErrors in response onyxData
        await act(async () => {
            latestOnfidoSuccess?.(ONFIDO_RESULT);
            await waitForBatchedUpdatesWithAct();
        });

        const onyxData = getLatestVerifyIdentityOnyxData();
        await act(async () => {
            await Onyx.update(onyxData.optimisticData ?? []);
            await waitForBatchedUpdatesWithAct();
        });
        await act(async () => {
            await Onyx.update([
                {
                    onyxMethod: Onyx.METHOD.MERGE,
                    key: ONYXKEYS.RAM_ONLY_WALLET_ONFIDO,
                    value: {fixableErrors: ['Please recapture your ID']},
                },
            ]);
            await Onyx.update(onyxData.successData ?? []);
            await waitForBatchedUpdatesWithAct();
        });

        // Then Onfido does not remount with the consumed token and server fixableErrors remain intact
        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);
        const storedWalletOnfido = await getOnyxValue(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO);
        expect(storedWalletOnfido?.hasAcceptedPrivacyPolicy).toBe(false);
        expect(storedWalletOnfido?.sdkToken).toBeUndefined();
        expect(storedWalletOnfido?.applicantID).toBeUndefined();
        expect(storedWalletOnfido?.fixableErrors).toEqual(['Please recapture your ID']);
    });

    it('keeps Onfido unmounted when VERIFY_IDENTITY fails', async () => {
        // Given the user is on the Settings > Wallet Verify identity route with an active Onfido session
        const routeProps = createMock<PlatformStackScreenProps<SettingsNavigatorParamList, typeof SCREENS.SETTINGS.WALLET.ENABLE_PAYMENTS>>({
            route: {
                key: 'enable-payments',
                name: SCREENS.SETTINGS.WALLET.ENABLE_PAYMENTS,
                params: {page: CONST.ENABLE_PAYMENTS.PAGE_NAMES.VERIFY_IDENTITY},
            },
        });
        renderWithProviders(<EnablePaymentsPage {...routeProps} />);
        await waitForBatchedUpdatesWithAct();
        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);

        // When VERIFY_IDENTITY fails and applies failureData
        await act(async () => {
            latestOnfidoSuccess?.(ONFIDO_RESULT);
            await waitForBatchedUpdatesWithAct();
        });
        const onyxData = getLatestVerifyIdentityOnyxData();
        await act(async () => {
            await Onyx.update(onyxData.optimisticData ?? []);
            await Onyx.update(onyxData.failureData ?? []);
            await waitForBatchedUpdatesWithAct();
        });

        // Then Onfido stays unmounted so the user can retry cleanly
        expect(mockOnfidoMount).toHaveBeenCalledTimes(1);
        const storedWalletOnfido = await getOnyxValue(ONYXKEYS.RAM_ONLY_WALLET_ONFIDO);
        expect(storedWalletOnfido?.hasAcceptedPrivacyPolicy).toBe(false);
        expect(storedWalletOnfido?.isLoading).toBe(false);
    });
});
