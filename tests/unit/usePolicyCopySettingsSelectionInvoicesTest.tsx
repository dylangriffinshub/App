import {renderHook} from '@testing-library/react-native';

import {LocaleContext} from '@components/LocaleContextProvider';
import type {LocaleContextProps} from '@components/LocaleContextProvider';
import OnyxListItemProvider from '@components/OnyxListItemProvider';

import usePolicyCopySettingsSelection from '@hooks/usePolicyCopySettingsSelection';

import CONST from '@src/CONST';
import IntlStore from '@src/languages/IntlStore';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Policy} from '@src/types/onyx';

import React from 'react';
import Onyx from 'react-native-onyx';

import createRandomPolicy from '../utils/collections/policies';
import createMock from '../utils/createMock';
import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';

jest.mock('@hooks/useConfirmModal', () => ({
    __esModule: true,
    default: () => ({showConfirmModal: jest.fn(() => Promise.resolve({action: 'cancel'}))}),
}));

jest.mock('@userActions/Policy/Policy', () => ({
    openDuplicatePolicyPage: jest.fn(),
}));

const SOURCE_POLICY_ID = '101';
const TARGET_POLICY_ID = '202';

function createCollectSource(overrides: Partial<Policy> = {}): Policy {
    return {
        ...createRandomPolicy(Number(SOURCE_POLICY_ID), CONST.POLICY.TYPE.TEAM),
        id: SOURCE_POLICY_ID,
        areInvoicesEnabled: true,
        areInvoiceFieldsEnabled: false,
        fieldList: {},
        ...overrides,
    };
}

function wrapper({children}: {children: React.ReactNode}) {
    return (
        <LocaleContext.Provider value={createMock<LocaleContextProps>({translate: TestHelper.translateLocal, numberFormat: (num) => String(num)})}>
            <OnyxListItemProvider>{children}</OnyxListItemProvider>
        </LocaleContext.Provider>
    );
}

describe('usePolicyCopySettingsSelection Invoices availability', () => {
    beforeAll(async () => {
        Onyx.init({keys: ONYXKEYS});
        await IntlStore.load(CONST.LOCALES.EN);
    });

    beforeEach(() => {
        global.fetch = TestHelper.createGlobalFetchMock();
    });

    afterEach(async () => {
        await Onyx.clear();
        await waitForBatchedUpdates();
        jest.clearAllMocks();
    });

    it('offers Invoices when duplicating a Collect workspace that only has company details set', async () => {
        // Given a Collect workspace with Invoices enabled, company details set, no markup, and no invoice fields.
        const sourcePolicy = createCollectSource({
            invoice: {companyName: 'Acme Corp', companyWebsite: 'https://acme.example.com'},
        });
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await waitForBatchedUpdates();

        // When selecting features to duplicate into a new workspace.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [], {isNewPolicy: true}), {wrapper});
        await waitForBatchedUpdates();

        const invoicesRow = result.current.listItems.find((item) => item.keyForList === 'invoices');

        // Then Invoices is offered and selected without leaking non-copied company details or inventing a 0% markup.
        expect(invoicesRow).toBeDefined();
        expect(invoicesRow?.isSelected).toBe(true);
        expect(invoicesRow?.alternateText).toBeUndefined();
        expect(result.current.effectiveSelectedFeatures).toContain('invoices');
    });

    it('offers Invoices when duplicating a workspace whose markup is zero', async () => {
        // Given a Collect workspace with Invoices enabled and the default zero markup.
        const sourcePolicy = createCollectSource({
            invoice: {markUp: 0, companyName: 'Acme Corp'},
        });
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await waitForBatchedUpdates();

        // When selecting features to duplicate into a new workspace.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [], {isNewPolicy: true}), {wrapper});
        await waitForBatchedUpdates();

        const invoicesRow = result.current.listItems.find((item) => item.keyForList === 'invoices');

        // Then Invoices remains offered and selected so areInvoicesEnabled is preserved.
        expect(invoicesRow?.isSelected).toBe(true);
        expect(result.current.effectiveSelectedFeatures).toContain('invoices');
    });

    it('offers Invoices when copying to an existing workspace that has Invoices disabled', async () => {
        // Given a source with Invoices enabled (no markup or invoice fields) and a target with Invoices disabled.
        const sourcePolicy = createCollectSource({invoice: {companyName: 'Acme Corp'}});
        const targetPolicy: Policy = {
            ...createRandomPolicy(Number(TARGET_POLICY_ID), CONST.POLICY.TYPE.TEAM),
            id: TARGET_POLICY_ID,
            areInvoicesEnabled: false,
        };
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${TARGET_POLICY_ID}`, targetPolicy);
        await waitForBatchedUpdates();

        // When selecting settings to copy to the target workspace.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [targetPolicy]), {wrapper});
        await waitForBatchedUpdates();

        const invoicesRow = result.current.listItems.find((item) => item.keyForList === 'invoices');

        // Then Invoices is offered and selected so the enabled toggle can be copied without advertising company details.
        expect(invoicesRow?.isSelected).toBe(true);
        expect(invoicesRow?.alternateText).toBeUndefined();
        expect(result.current.effectiveSelectedFeatures).toContain('invoices');
    });

    it('hides Invoices when copying to targets that already have Invoices enabled and no transferable invoice settings exist', async () => {
        // Given a source and target both with Invoices enabled, no markup or invoice fields, and an unrelated business bank account.
        const sourcePolicy = createCollectSource({invoice: {companyName: 'Acme Corp'}});
        const targetPolicy: Policy = {
            ...createRandomPolicy(Number(TARGET_POLICY_ID), CONST.POLICY.TYPE.TEAM),
            id: TARGET_POLICY_ID,
            areInvoicesEnabled: true,
        };
        await Onyx.set(ONYXKEYS.BANK_ACCOUNT_LIST, {bank: {accountData: {type: CONST.BANK_ACCOUNT.TYPE.BUSINESS}}});
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${TARGET_POLICY_ID}`, targetPolicy);
        await waitForBatchedUpdates();

        // When selecting settings to copy to the already-enabled target.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [targetPolicy]), {wrapper});
        await waitForBatchedUpdates();

        // Then Invoices stays hidden because neither the toggle nor any transferable setting differs.
        expect(result.current.listItems.find((item) => item.keyForList === 'invoices')).toBeUndefined();
        expect(result.current.effectiveSelectedFeatures).not.toContain('invoices');
    });

    it('hides Invoices when copying to an unresolved target without transferable invoice settings', async () => {
        // Given a source with Invoices enabled but no markup or invoice fields, and an unloaded target.
        const sourcePolicy = createCollectSource({invoice: {}});
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await waitForBatchedUpdates();

        // When selecting settings with an undefined target entry.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [undefined]), {wrapper});
        await waitForBatchedUpdates();

        // Then Invoices stays hidden until the target policy loads.
        expect(result.current.listItems.find((item) => item.keyForList === 'invoices')).toBeUndefined();
    });

    it('hides Invoices when duplicating a workspace whose Invoices feature is disabled', async () => {
        // Given a source workspace with Invoices disabled even though a markup value is present.
        const sourcePolicy = createCollectSource({areInvoicesEnabled: false, invoice: {markUp: 25}});
        await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${SOURCE_POLICY_ID}`, sourcePolicy);
        await waitForBatchedUpdates();

        // When selecting features to duplicate.
        const {result} = renderHook(() => usePolicyCopySettingsSelection(sourcePolicy, [], {isNewPolicy: true}), {wrapper});
        await waitForBatchedUpdates();

        // Then Invoices is not offered.
        expect(result.current.listItems.find((item) => item.keyForList === 'invoices')).toBeUndefined();
    });
});
