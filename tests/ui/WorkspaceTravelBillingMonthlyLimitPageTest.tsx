import {act, fireEvent, render, screen, waitFor} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import {CurrencyListContextProvider} from '@components/CurrencyListContextProvider';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import {ModalActions, ModalProvider} from '@components/Modal/Global/ModalContext';
import OnyxListItemProvider from '@components/OnyxListItemProvider';

import {updateTravelBillingMonthlyLimit} from '@libs/actions/TravelBilling';
import type * as TravelBillingActions from '@libs/actions/TravelBilling';
import Navigation from '@libs/Navigation/Navigation';
import createPlatformStackNavigator from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigator';
import {getTravelBillingCardSettingsKey} from '@libs/TravelBillingUtils';

import type {SettingsNavigatorParamList} from '@navigation/types';

import WorkspaceTravelBillingMonthlyLimitPage from '@pages/workspace/travel/WorkspaceTravelBillingMonthlyLimitPage';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import SCREENS from '@src/SCREENS';

import {PortalProvider} from '@gorhom/portal';
import {NavigationContainer} from '@react-navigation/native';
import React from 'react';
import Onyx from 'react-native-onyx';

import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

const POLICY_ID = 'testPolicy123';
const FUND_ID = 999888; // Must match the literal returned by the useDefaultFundID mock below.
const CURRENT_LIMIT_CENTS = 10000; // $100.00 current monthly limit.
const REDUCED_LIMIT_CENTS = 5000; // $50.00, a lower value that triggers the "Reduce limit" confirmation.

const TRAVEL_LIMIT_ZERO_CENTS = 0;
const TRAVEL_LIMIT_FIVE_THOUSAND_CENTS = 500000;
const TEN_THOUSAND_LIMIT_CENTS = 1000000; // $10,000.00 default per-member monthly spend limit.

// jest.mock() factories are hoisted, so they can only reference literal values (not the constants above).
jest.mock('@hooks/useDefaultFundID', () => ({
    __esModule: true,
    default: () => 999888, // Must match FUND_ID.
}));

jest.mock('@libs/actions/TravelBilling', () => {
    const actual = jest.requireActual<typeof TravelBillingActions>('@libs/actions/TravelBilling');
    return {
        ...actual,
        updateTravelBillingMonthlyLimit: jest.fn(),
    };
});

const mockShowConfirmModal = jest.fn();

jest.mock('@hooks/useConfirmModal', () =>
    jest.fn().mockImplementation(() => ({
        showConfirmModal: mockShowConfirmModal,
        closeModal: jest.fn(),
    })),
);

const Stack = createPlatformStackNavigator<SettingsNavigatorParamList>();

const getAmountLabel = () => TestHelper.translateLocal('iou.amount');
const getSaveLabel = () => TestHelper.translateLocal('common.save');

const renderPage = () =>
    render(
        <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider, CurrencyListContextProvider]}>
            <PortalProvider>
                <ModalProvider>
                    <NavigationContainer>
                        <Stack.Navigator initialRouteName={SCREENS.WORKSPACE.TRAVEL_SETTINGS_MONTHLY_LIMIT}>
                            <Stack.Screen
                                name={SCREENS.WORKSPACE.TRAVEL_SETTINGS_MONTHLY_LIMIT}
                                component={WorkspaceTravelBillingMonthlyLimitPage}
                                initialParams={{policyID: POLICY_ID}}
                            />
                        </Stack.Navigator>
                    </NavigationContainer>
                </ModalProvider>
            </PortalProvider>
        </ComposeProviders>,
    );

/** Waits for the form to be interactive (Save button rendered), then returns the enabled Save button. */
const waitForSaveButton = async () => {
    await waitForBatchedUpdatesWithAct();
    await waitFor(() => {
        expect(screen.getByRole(CONST.ROLE.BUTTON, {name: getSaveLabel()})).toBeOnTheScreen();
    });
    return screen.getByRole(CONST.ROLE.BUTTON, {name: getSaveLabel()});
};

/** Enter a monthly limit and press Save. */
const enterLimitAndSave = async (amount: string) => {
    const input = screen.getByLabelText(getAmountLabel());
    fireEvent.changeText(input, amount);
    await waitForBatchedUpdatesWithAct();

    fireEvent.press(screen.getByRole(CONST.ROLE.BUTTON, {name: getSaveLabel()}));
    await waitForBatchedUpdatesWithAct();
};

/** Enter a lower monthly limit and press Save, which opens the (mocked) "Reduce limit" confirmation. */
const reduceLimitAndSave = async () => {
    await enterLimitAndSave('50'); // $50.00, below the $100.00 current limit.
};

const setTravelSettings = async (overrides: Record<string, unknown>) => {
    await act(async () => {
        await Onyx.set(getTravelBillingCardSettingsKey(FUND_ID), {
            [CONST.TRAVEL.PROGRAM_TRAVEL_US]: {
                linkedPolicyIDs: [POLICY_ID],
                ...overrides,
            },
        });
        await waitForBatchedUpdatesWithAct();
    });
};

const getLimitExceedsError = (travelLimit: string) =>
    TestHelper.translateLocal('workspace.moreFeatures.travel.travelBilling.travelBillingSection.subsections.limitExceedsTravelLimit', {travelLimit});

describe('WorkspaceTravelBillingMonthlyLimitPage', () => {
    let goBackSpy: jest.SpyInstance;
    let microtaskQueueSpy: jest.SpyInstance;

    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        // A real navigation stack is used so the goBack reference passed to the microtask queue is the spied one.
        goBackSpy = jest.spyOn(Navigation, 'goBack').mockImplementation(() => {});
        microtaskQueueSpy = jest.spyOn(Navigation, 'setNavigationActionToMicrotaskQueue').mockImplementation((callback) => callback?.());

        // Seed a travel feed that lists the policy, with a current monthly spend limit of $100.00 so reducing to $50.00 triggers the confirmation.
        await act(async () => {
            await Onyx.merge(getTravelBillingCardSettingsKey(FUND_ID), {
                [CONST.TRAVEL.PROGRAM_TRAVEL_US]: {linkedPolicyIDs: [POLICY_ID], monthlySpendLimitPerUser: CURRENT_LIMIT_CENTS},
            });
            await waitForBatchedUpdatesWithAct();
        });
    });

    afterEach(async () => {
        jest.clearAllMocks();
        jest.restoreAllMocks();
        await act(async () => {
            await Onyx.clear();
            await waitForBatchedUpdatesWithAct();
        });
    });

    it('leaves the Save button enabled and does not update the limit when the reduce-limit confirmation is cancelled', async () => {
        // Given the confirmation resolves as cancelled (any action other than CONFIRM)
        mockShowConfirmModal.mockResolvedValue({action: ModalActions.CLOSE});

        renderPage();
        await waitForSaveButton();

        // When the user reduces the limit, presses Save, and cancels the confirmation
        await reduceLimitAndSave();

        // Then the limit is not updated and the page does not navigate away
        expect(updateTravelBillingMonthlyLimit).not.toHaveBeenCalled();
        expect(microtaskQueueSpy).not.toHaveBeenCalled();
        expect(goBackSpy).not.toHaveBeenCalled();

        // And the Save button remains on screen and enabled (no stuck loading spinner)
        const saveButton = screen.getByRole(CONST.ROLE.BUTTON, {name: getSaveLabel()});
        expect(saveButton).toBeOnTheScreen();
        expect(saveButton).toBeEnabled();
    });

    it('updates the limit and navigates back when the reduce-limit confirmation is confirmed', async () => {
        // Given the confirmation resolves as confirmed
        mockShowConfirmModal.mockResolvedValue({action: ModalActions.CONFIRM});

        renderPage();
        await waitForSaveButton();

        // When the user reduces the limit, presses Save, and confirms the reduction
        await reduceLimitAndSave();

        // Then the limit is updated with the reduced value (passing the previous limit) and the page navigates back
        expect(updateTravelBillingMonthlyLimit).toHaveBeenCalledWith(FUND_ID, REDUCED_LIMIT_CENTS, CURRENT_LIMIT_CENTS);
        expect(microtaskQueueSpy).toHaveBeenCalledWith(goBackSpy);
    });

    it('allows lowering the monthly limit when the current travel limit is $0.00', async () => {
        // Given a workspace whose travel limit is 0 while its current per-member limit is $10,000.00
        mockShowConfirmModal.mockResolvedValue({action: ModalActions.CONFIRM});
        await setTravelSettings({limit: TRAVEL_LIMIT_ZERO_CENTS, monthlySpendLimitPerUser: TEN_THOUSAND_LIMIT_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin lowers the limit to $50.00 and confirms the reduction
        await enterLimitAndSave('50');

        // Then no $0.00 validation error appears and the reduced limit is saved
        expect(screen.queryByText(getLimitExceedsError('$0.00'))).not.toBeOnTheScreen();
        expect(mockShowConfirmModal).toHaveBeenCalled();
        expect(updateTravelBillingMonthlyLimit).toHaveBeenCalledWith(FUND_ID, REDUCED_LIMIT_CENTS, TEN_THOUSAND_LIMIT_CENTS);
        expect(microtaskQueueSpy).toHaveBeenCalledWith(goBackSpy);
    });

    it('allows lowering the monthly limit when remainingLimit is $0.00', async () => {
        // Given a workspace that exposes remainingLimit: 0 instead of limit
        mockShowConfirmModal.mockResolvedValue({action: ModalActions.CONFIRM});
        await setTravelSettings({remainingLimit: TRAVEL_LIMIT_ZERO_CENTS, monthlySpendLimitPerUser: TEN_THOUSAND_LIMIT_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin lowers the limit to $50.00 and confirms
        await enterLimitAndSave('50');

        // Then no $0.00 validation error appears and the reduced limit is saved
        expect(screen.queryByText(getLimitExceedsError('$0.00'))).not.toBeOnTheScreen();
        expect(updateTravelBillingMonthlyLimit).toHaveBeenCalledWith(FUND_ID, REDUCED_LIMIT_CENTS, TEN_THOUSAND_LIMIT_CENTS);
    });

    it('allows lowering the monthly limit when the new value is still above a shrunk positive travel limit', async () => {
        // Given the company travel limit ($5,000.00) is lower than the current per-member limit ($10,000.00)
        mockShowConfirmModal.mockResolvedValue({action: ModalActions.CONFIRM});
        await setTravelSettings({limit: TRAVEL_LIMIT_FIVE_THOUSAND_CENTS, monthlySpendLimitPerUser: TEN_THOUSAND_LIMIT_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin lowers the per-member limit from $10,000.00 to $7,000.00
        await enterLimitAndSave('7000');

        // Then it is allowed to reduce exposure and saves $7,000.00
        expect(screen.queryByText(getLimitExceedsError('$5,000.00'))).not.toBeOnTheScreen();
        expect(updateTravelBillingMonthlyLimit).toHaveBeenCalledWith(FUND_ID, 700000, TEN_THOUSAND_LIMIT_CENTS);
    });

    it('allows saving the unchanged current monthly limit when the travel limit is $0.00', async () => {
        // Given the current per-member limit is already $10,000.00 while the travel limit is $0.00
        await setTravelSettings({limit: TRAVEL_LIMIT_ZERO_CENTS, monthlySpendLimitPerUser: TEN_THOUSAND_LIMIT_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin saves without increasing the amount
        await enterLimitAndSave('10000');

        // Then no validation error blocks saving the existing value
        expect(screen.queryByText(getLimitExceedsError('$0.00'))).not.toBeOnTheScreen();
        expect(mockShowConfirmModal).not.toHaveBeenCalled();
        expect(updateTravelBillingMonthlyLimit).toHaveBeenCalledWith(FUND_ID, TEN_THOUSAND_LIMIT_CENTS, TEN_THOUSAND_LIMIT_CENTS);
    });

    it('rejects raising the monthly limit above $0.00 when both the travel limit and current limit are $0.00', async () => {
        // Given both the travel limit and current per-member limit are $0.00
        await setTravelSettings({limit: TRAVEL_LIMIT_ZERO_CENTS, monthlySpendLimitPerUser: TRAVEL_LIMIT_ZERO_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin attempts to raise the limit to $50.00
        await enterLimitAndSave('50');

        // Then the $0.00 cap is still enforced
        expect(screen.getByText(getLimitExceedsError('$0.00'))).toBeOnTheScreen();
        expect(updateTravelBillingMonthlyLimit).not.toHaveBeenCalled();
    });

    it('rejects raising the monthly limit above the current limit when the travel limit is $0.00', async () => {
        // Given the travel limit is $0.00 and current per-member limit is $10,000.00
        await setTravelSettings({limit: TRAVEL_LIMIT_ZERO_CENTS, monthlySpendLimitPerUser: TEN_THOUSAND_LIMIT_CENTS});

        renderPage();
        await waitForSaveButton();

        // When the admin attempts to raise the limit to $10,001.00
        await enterLimitAndSave('10001');

        // Then the validation error with $0.00 is displayed and Save does not submit
        expect(screen.getByText(getLimitExceedsError('$0.00'))).toBeOnTheScreen();
        expect(updateTravelBillingMonthlyLimit).not.toHaveBeenCalled();
    });

    it('rejects raising the monthly limit above a positive travel limit', async () => {
        // Given the travel limit is $5,000.00 and current per-member limit is $1,000.00
        await setTravelSettings({limit: TRAVEL_LIMIT_FIVE_THOUSAND_CENTS, monthlySpendLimitPerUser: 100000});

        renderPage();
        await waitForSaveButton();

        // When the admin attempts to raise the limit to $6,000.00
        await enterLimitAndSave('6000');

        // Then the validation error with $5,000.00 is displayed and Save does not submit
        expect(screen.getByText(getLimitExceedsError('$5,000.00'))).toBeOnTheScreen();
        expect(updateTravelBillingMonthlyLimit).not.toHaveBeenCalled();
    });
});
