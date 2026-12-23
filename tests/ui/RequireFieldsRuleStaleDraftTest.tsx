import {act, cleanup, fireEvent, render, screen} from '@testing-library/react-native';

import usePolicy from '@hooks/usePolicy';
import usePolicyCategoryPickerCategories from '@hooks/usePolicyCategoryPickerCategories';
import usePolicyData from '@hooks/usePolicyData';
import type PolicyData from '@hooks/usePolicyData/types';

import {clearDraftRequireFieldsRule, setDraftRequireFieldsRule} from '@libs/actions/User';
import * as RequireFieldsRulesUtils from '@libs/RequireFieldsRulesUtils';

import RequireFieldsRuleCategoryPageBase from '@pages/workspace/rules/RequireFieldsRules/RequireFieldsRuleCategoryPageBase';
import RequireFieldsRulePageBase from '@pages/workspace/rules/RequireFieldsRules/RequireFieldsRulePageBase';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {PolicyCategories, PolicyCategory} from '@src/types/onyx';

import type * as ReactNavigationNative from '@react-navigation/native';

import React from 'react';
import Onyx from 'react-native-onyx';

import createRandomPolicy from '../utils/collections/policies';
import getOnyxValue from '../utils/getOnyxValue';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

let latestPickerOnSave: ((value?: string) => void) | undefined;
let latestPickerSelectedItem: {name: string; value: string} | undefined;

jest.mock('@react-navigation/native', () => {
    const actualNavigation = jest.requireActual<typeof ReactNavigationNative>('@react-navigation/native');
    return {
        ...actualNavigation,
        useFocusEffect: jest.fn(),
    };
});
jest.mock('@hooks/useLocalize', () =>
    jest.fn(() => ({
        translate: (key: string) => key,
        formatPhoneNumber: (phoneNumber: string) => phoneNumber,
    })),
);
jest.mock('@hooks/useThemeStyles', () =>
    jest.fn(
        () =>
            new Proxy(
                {},
                {
                    get: () => ({}),
                },
            ),
    ),
);
jest.mock('@hooks/useLazyAsset', () => ({
    useMemoizedLazyExpensifyIcons: jest.fn(
        () =>
            new Proxy(
                {},
                {
                    get: (_target, iconName) => iconName,
                },
            ),
    ),
}));
jest.mock('@hooks/usePolicy', () => jest.fn());
jest.mock('@hooks/usePolicyData', () => jest.fn());
jest.mock('@hooks/usePolicyCategoryPickerCategories', () => jest.fn());
jest.mock('@hooks/usePolicyFeatureWriteAccess', () => jest.fn(() => ({canWrite: true, showReadOnlyModal: jest.fn()})));
jest.mock('@hooks/usePermissions', () => jest.fn(() => ({isBetaEnabled: () => false, isBetaEnabledOrUnknown: () => false})));
jest.mock('@hooks/useCategoryRuleCreateBackPath', () => jest.fn(() => undefined));
jest.mock('@hooks/useReviewWorkspaceSettingsTaskCompletion', () => jest.fn(() => () => ({})));
jest.mock('@pages/workspace/rules/useRuleDeleteHeaderProps', () => jest.fn(() => ({deleteIconButtonProps: undefined})));
jest.mock('@pages/workspace/rules/DescribeRuleButton', () => () => null);
jest.mock('@libs/Navigation/Navigation', () => ({
    goBack: jest.fn(),
    navigate: jest.fn(),
}));
jest.mock(
    '@pages/workspace/AccessOrNotFoundWrapper',
    () =>
        ({children}: {children: React.ReactNode}) =>
            children,
);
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
jest.mock('@components/Header/composed/HeaderWithBackButtonAndTitle', () => () => null);
jest.mock('@components/Header', () => ({IconButton: () => null}));
jest.mock('@components/Text', () => () => null);
jest.mock('@components/ActivityIndicator', () => () => null);
jest.mock('@components/Rule/RuleCategoriesDisabledEmptyState', () => () => null);
jest.mock('@components/FormAlertWithSubmitButton', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {Pressable, Text} = jest.requireActual<{
        Pressable: React.ComponentType<{onPress?: () => void; testID?: string; children?: React.ReactNode}>;
        Text: React.ComponentType<{children?: React.ReactNode}>;
    }>('react-native');
    return ({onSubmit, buttonText}: {onSubmit: () => void; buttonText: string}) =>
        ReactModule.createElement(Pressable, {testID: 'save-rule-button', onPress: onSubmit}, ReactModule.createElement(Text, null, buttonText));
});
jest.mock('@components/MenuItem', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {Text} = jest.requireActual<{Text: React.ComponentType<{children?: React.ReactNode}>}>('react-native');
    const Passthrough = ({children}: {children?: React.ReactNode}) => ReactModule.createElement(ReactModule.Fragment, null, children);
    return {
        Root: Passthrough,
        Row: Passthrough,
        Leading: Passthrough,
        IconNarrow: () => null,
        FieldValue: ({children}: {children?: React.ReactNode}) => ReactModule.createElement(Text, null, `category: ${typeof children === 'string' ? children : ''}`),
        Trailing: Passthrough,
        Chevron: () => null,
        HelpText: () => null,
    };
});
jest.mock('@components/MenuItem/presets/MenuItemField', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    return {
        Content: ({children}: {children?: React.ReactNode}) => ReactModule.createElement(ReactModule.Fragment, null, children),
    };
});
jest.mock('@components/RequireFieldsRules/FieldRequirementSettingRow', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const {Text} = jest.requireActual<{Text: React.ComponentType<{children?: React.ReactNode}>}>('react-native');
    return ({fieldKey, setting}: {fieldKey: string; setting: string | undefined}) => ReactModule.createElement(Text, null, `${fieldKey}: ${setting ?? 'unset'}`);
});
jest.mock('@components/Rule/RuleSelectionBase', () => {
    const ReactModule = jest.requireActual<typeof React>('react');
    const RuleSelectionBase = ({children}: {children?: React.ReactNode}) => ReactModule.createElement(ReactModule.Fragment, null, children);
    RuleSelectionBase.Picker = ({selectedItem, onSave}: {selectedItem?: {name: string; value: string}; onSave: (value?: string) => void}) => {
        latestPickerSelectedItem = selectedItem;
        latestPickerOnSave = onSave;
        return null;
    };
    return RuleSelectionBase;
});

const POLICY_ID = 'policy1';
const OTHER_POLICY_ID = 'policy2';
const TEST_ID = 'RequireFieldsRuleStaleDraftTest';
const CATEGORY_A = 'CategoryA';
const CATEGORY_B = 'CategoryB';
const CATEGORY_C = 'CategoryC';

const mockedUsePolicy = jest.mocked(usePolicy);
const mockedUsePolicyData = jest.mocked(usePolicyData);
const mockedUsePolicyCategoryPickerCategories = jest.mocked(usePolicyCategoryPickerCategories);

function makeCategory(name: string, overrides: Partial<PolicyCategory> = {}): PolicyCategory {
    return {
        name,
        enabled: true,
        areCommentsRequired: false,
        areAttendeesRequired: false,
        maxAmountNoReceipt: null,
        maxAmountNoItemizedReceipt: null,
        ...overrides,
    };
}

function buildCategories(): PolicyCategories {
    return {
        [CATEGORY_A]: makeCategory(CATEGORY_A, {areCommentsRequired: true}),
        [CATEGORY_B]: makeCategory(CATEGORY_B, {maxAmountNoReceipt: 0}),
        [CATEGORY_C]: makeCategory(CATEGORY_C),
    };
}

async function seedPolicy(policyID: string, categories: PolicyCategories) {
    const policy = {...createRandomPolicy(0, CONST.POLICY.TYPE.CORPORATE), id: policyID, role: CONST.POLICY.ROLE.ADMIN, areCategoriesEnabled: true};
    mockedUsePolicy.mockImplementation((id) => (id === policyID ? policy : undefined));
    mockedUsePolicyData.mockImplementation(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only policy data; editors read policy and categories.
        (id) => ({policy: id === policyID ? policy : undefined, categories: id === policyID ? categories : {}, tags: {}, reports: []}) as unknown as PolicyData,
    );
    mockedUsePolicyCategoryPickerCategories.mockImplementation(({policyID: id}) => ({
        categories: id === policyID ? Object.values(categories) : [],
        policyCategories: id === policyID ? categories : undefined,
        areCategoriesEnabled: true,
        isLoading: false,
        isOffline: false,
    }));
    await act(async () => {
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY_CATEGORIES}${policyID}`, categories);
    });
}

describe('RequireFieldsRulePageBase stale draft protection', () => {
    let deleteSpy: jest.SpyInstance;
    let saveSpy: jest.SpyInstance;

    beforeEach(async () => {
        jest.clearAllMocks();
        latestPickerOnSave = undefined;
        latestPickerSelectedItem = undefined;
        deleteSpy = jest.spyOn(RequireFieldsRulesUtils, 'deleteRequireFieldsRule').mockImplementation(jest.fn());
        saveSpy = jest.spyOn(RequireFieldsRulesUtils, 'saveRequireFieldsRule').mockImplementation(jest.fn());
        await seedPolicy(POLICY_ID, buildCategories());
    });

    afterEach(async () => {
        cleanup();
        deleteSpy.mockRestore();
        saveSpy.mockRestore();
        await act(async () => {
            clearDraftRequireFieldsRule();
            await Onyx.clear();
        });
    });

    it('ignores a stale leftover draft for category A when opening category B and never retargets save', async () => {
        const staleDraft = {
            category: CATEGORY_A,
            descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
            attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
        };
        await act(async () => {
            await Onyx.set(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM, staleDraft);
        });

        render(
            <RequireFieldsRulePageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_B}`)).toBeOnTheScreen();
        expect(screen.getByText(`descriptionSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE}`)).toBeOnTheScreen();
        expect(screen.getByText(`receiptSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();
        expect(await getOnyxValue(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM)).toEqual({
            category: CATEGORY_B,
            descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
            itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
        });

        fireEvent.press(screen.getByTestId('save-rule-button'));
        await waitForBatchedUpdatesWithAct();

        expect(deleteSpy).not.toHaveBeenCalled();
        expect(saveSpy).not.toHaveBeenCalled();
    });

    it('does not copy stale category A settings onto category B when category B draft arrives after mount', async () => {
        await act(async () => {
            await Onyx.set(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM, {
                category: CATEGORY_A,
                descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
                attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            });
        });

        render(
            <RequireFieldsRulePageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        await act(async () => {
            setDraftRequireFieldsRule({
                category: CATEGORY_B,
                descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
                itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            });
        });
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_B}`)).toBeOnTheScreen();
        expect(screen.getByText(`descriptionSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE}`)).toBeOnTheScreen();
        expect(screen.getByText(`receiptSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();
        expect(await getOnyxValue(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM)).toEqual({
            category: CATEGORY_B,
            descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
            itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
        });
    });

    it('preserves an intentional in-session category reassignment made through the category picker across remount', async () => {
        await act(async () => {
            setDraftRequireFieldsRule({
                category: CATEGORY_B,
                descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
                itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            });
        });
        await waitForBatchedUpdatesWithAct();

        const picker = render(
            <RequireFieldsRuleCategoryPageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(latestPickerOnSave).toBeDefined();
        await act(async () => {
            latestPickerOnSave?.(CATEGORY_C);
        });
        picker.unmount();

        // Simulate remounting the edit page for B after the picker saved C.
        render(
            <RequireFieldsRulePageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_C}`)).toBeOnTheScreen();
        expect(screen.getByText(`receiptSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();

        fireEvent.press(screen.getByTestId('save-rule-button'));
        await waitForBatchedUpdatesWithAct();

        expect(deleteSpy).toHaveBeenCalledTimes(1);
        expect(deleteSpy).toHaveBeenCalledWith(expect.anything(), CATEGORY_B, false, expect.anything());
        expect(saveSpy).toHaveBeenCalledTimes(1);
        expect(saveSpy).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({category: CATEGORY_C, receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}),
            false,
            expect.anything(),
        );
    });

    it('ignores a leftover reassigned draft when reopening category B after a simulated reload', async () => {
        await act(async () => {
            setDraftRequireFieldsRule({
                category: CATEGORY_B,
                descriptionSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                attendeesSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
                receiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE,
                itemizedReceiptSetting: CONST.FIELD_REQUIREMENTS_DIRECTION.DO_NOT_REQUIRE,
            });
        });
        await waitForBatchedUpdatesWithAct();

        const picker = render(
            <RequireFieldsRuleCategoryPageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        await act(async () => {
            latestPickerOnSave?.(CATEGORY_C);
        });
        picker.unmount();
        const persistedDraft = await getOnyxValue(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM);

        // Clearing resets in-memory reassignment provenance as a reload/app-kill does; re-seeding
        // the saved draft models a stale persisted form surviving across launches.
        await act(async () => {
            clearDraftRequireFieldsRule();
        });
        await act(async () => {
            await Onyx.set(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM, persistedDraft ?? null);
        });

        render(
            <RequireFieldsRulePageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_B}`)).toBeOnTheScreen();
        expect(await getOnyxValue(ONYXKEYS.FORMS.REQUIRE_FIELDS_RULE_FORM)).toEqual(expect.objectContaining({category: CATEGORY_B}));

        fireEvent.press(screen.getByTestId('save-rule-button'));
        await waitForBatchedUpdatesWithAct();

        expect(deleteSpy).not.toHaveBeenCalled();
        expect(saveSpy).not.toHaveBeenCalled();
    });

    it('does not leak an in-session reassignment from one workspace into another workspace', async () => {
        const policyOneCategories = buildCategories();
        const policyTwoCategories: PolicyCategories = {
            [CATEGORY_B]: makeCategory(CATEGORY_B, {areCommentsRequired: true}),
            [CATEGORY_C]: makeCategory(CATEGORY_C),
        };
        const policyOne = {...createRandomPolicy(0, CONST.POLICY.TYPE.CORPORATE), id: POLICY_ID, role: CONST.POLICY.ROLE.ADMIN, areCategoriesEnabled: true};
        const policyTwo = {...createRandomPolicy(1, CONST.POLICY.TYPE.CORPORATE), id: OTHER_POLICY_ID, role: CONST.POLICY.ROLE.ADMIN, areCategoriesEnabled: true};
        mockedUsePolicy.mockImplementation((id) => (id === POLICY_ID ? policyOne : policyTwo));
        mockedUsePolicyData.mockImplementation(
            (id) =>
                // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test-only policy data; editors read policy and categories.
                ({
                    policy: id === POLICY_ID ? policyOne : policyTwo,
                    categories: id === POLICY_ID ? policyOneCategories : policyTwoCategories,
                    tags: {},
                    reports: [],
                }) as unknown as PolicyData,
        );
        mockedUsePolicyCategoryPickerCategories.mockImplementation(({policyID: id}) => ({
            categories: Object.values(id === POLICY_ID ? policyOneCategories : policyTwoCategories),
            policyCategories: id === POLICY_ID ? policyOneCategories : policyTwoCategories,
            areCategoriesEnabled: true,
            isLoading: false,
            isOffline: false,
        }));
        await act(async () => {
            await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY_CATEGORIES}${OTHER_POLICY_ID}`, policyTwoCategories);
        });

        const picker = render(
            <RequireFieldsRuleCategoryPageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
            />,
        );
        await waitForBatchedUpdatesWithAct();
        await act(async () => {
            latestPickerOnSave?.(CATEGORY_C);
        });
        picker.unmount();

        render(
            <RequireFieldsRulePageBase
                policyID={OTHER_POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_B}`)).toBeOnTheScreen();
        expect(screen.getByText(`descriptionSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();
    });

    it('falls back to the route category and preserves its settings when the category picker opens with an empty draft', async () => {
        const categories: PolicyCategories = {
            [CATEGORY_B]: makeCategory(CATEGORY_B, {areCommentsRequired: true, maxAmountNoReceipt: 0}),
            [CATEGORY_C]: makeCategory(CATEGORY_C),
        };
        await seedPolicy(POLICY_ID, categories);

        const picker = render(
            <RequireFieldsRuleCategoryPageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(latestPickerSelectedItem).toEqual({name: CATEGORY_B, value: CATEGORY_B});
        await act(async () => {
            latestPickerOnSave?.(CATEGORY_C);
        });
        picker.unmount();

        render(
            <RequireFieldsRulePageBase
                policyID={POLICY_ID}
                categoryName={CATEGORY_B}
                testID={TEST_ID}
            />,
        );
        await waitForBatchedUpdatesWithAct();

        expect(screen.getByText(`category: ${CATEGORY_C}`)).toBeOnTheScreen();
        expect(screen.getByText(`descriptionSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();
        expect(screen.getByText(`receiptSetting: ${CONST.FIELD_REQUIREMENTS_DIRECTION.REQUIRE}`)).toBeOnTheScreen();
    });
});
