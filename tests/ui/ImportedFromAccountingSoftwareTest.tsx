import {PortalProvider} from '@gorhom/portal';
import {render, screen} from '@testing-library/react-native';
import React from 'react';
import Onyx from 'react-native-onyx';
import ComposeProviders from '@components/ComposeProviders';
import ImportedFromAccountingSoftware from '@components/ImportedFromAccountingSoftware';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import {ModalProvider} from '@components/Modal/Global/ModalContext';
import OnyxListItemProvider from '@components/OnyxListItemProvider';
import {CurrentReportIDContextProvider} from '@hooks/useCurrentReportID';
import WorkspaceFieldsSection from '@pages/workspace/fields/WorkspaceFieldsSection';
import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import ROUTES from '@src/ROUTES';
import type {Policy} from '@src/types/onyx';
import type {QBOConnectionConfig} from '@src/types/onyx/Policy';
import createMock from '../utils/createMock';
import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

TestHelper.setupGlobalFetchMock();

const POLICY_ID = '1234567890';

type JsonTree = ReturnType<typeof screen.toJSON>;
type JsonNode = Exclude<JsonTree, unknown[] | null>;

function isJsonNode(value: unknown): value is JsonNode {
    return typeof value === 'object' && value !== null && !Array.isArray(value) && 'type' in value;
}

function collectTextContent(node: unknown): string {
    if (typeof node === 'string' || typeof node === 'number') {
        return String(node);
    }
    if (Array.isArray(node)) {
        return node.map(collectTextContent).join('');
    }
    if (!isJsonNode(node) || !node.children) {
        return '';
    }
    return node.children.map(collectTextContent).join('');
}

function findPathToNode(node: unknown, predicate: (candidate: JsonNode) => boolean, ancestors: JsonNode[] = []): JsonNode[] | undefined {
    if (Array.isArray(node)) {
        for (const item of node) {
            const found = findPathToNode(item, predicate, ancestors);
            if (found) {
                return found;
            }
        }
        return undefined;
    }
    if (!isJsonNode(node)) {
        return undefined;
    }
    const currentPath = [...ancestors, node];
    if (predicate(node)) {
        return currentPath;
    }
    if (!node.children) {
        return undefined;
    }
    for (const child of node.children) {
        const found = findPathToNode(child, predicate, currentPath);
        if (found) {
            return found;
        }
    }
    return undefined;
}

describe('ImportedFromAccountingSoftware', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        await Onyx.clear();
        await waitForBatchedUpdatesWithAct();
    });

    it('keeps the trailing period inside the same inline-flex container as the final settings word', async () => {
        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider, CurrentReportIDContextProvider]}>
                <PortalProvider>
                    <ModalProvider>
                        <ImportedFromAccountingSoftware
                            policyID={POLICY_ID}
                            currentConnectionName="QuickBooks Online"
                            connectedIntegration={CONST.POLICY.CONNECTIONS.NAME.QBO}
                            translatedText="Your report fields are imported from QuickBooks Online. Manage them in"
                            shouldShow
                            customTagName="Class"
                        />
                    </ModalProvider>
                </PortalProvider>
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        const tree = screen.toJSON();
        const settingsContainer = findPathToNode(tree, (node) => node.type === 'View' && node.props.accessibilityLabel === 'QuickBooks Online settings')?.at(-1);
        expect(settingsContainer).toBeDefined();

        const lastWordView = findPathToNode(
            settingsContainer,
            (node) => node.type === 'View' && collectTextContent(node).includes('settings') && !(node.children ?? []).some((child) => isJsonNode(child) && child.type === 'View'),
        )?.at(-1);
        expect(lastWordView).toBeDefined();
        expect(collectTextContent(lastWordView)).toBe('settings. ');

        const linkTextNode = findPathToNode(lastWordView, (node) => node.type === 'Text' && node.props.role === CONST.ROLE.LINK)?.at(-1);
        expect(collectTextContent(linkTextNode)).toBe('settings');
        expect(screen.getByText(/Class/)).toBeOnTheScreen();
    });

    it('renders ImportedFromAccountingSoftware inside a View subtitle container in WorkspaceFieldsSection', async () => {
        const policy = createMock<Policy>({
            id: POLICY_ID,
            type: CONST.POLICY.TYPE.CORPORATE,
            role: CONST.POLICY.ROLE.ADMIN,
            areReportFieldsEnabled: true,
            connections: {
                [CONST.POLICY.CONNECTIONS.NAME.QBO]: {
                    lastSync: {
                        successfulDate: '2026-01-01T00:00:00.000Z',
                    },
                    config: createMock<QBOConnectionConfig>({}),
                },
            },
        });

        render(
            <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider, CurrentReportIDContextProvider]}>
                <PortalProvider>
                    <ModalProvider>
                        <WorkspaceFieldsSection
                            policy={policy}
                            policyID={POLICY_ID}
                            isEnabled
                            fieldFilter={(field) => field.fieldID !== CONST.REPORT_FIELD_TITLE_FIELD_ID}
                            titleKey="workspace.common.reportFields"
                            subtitleKey="workspace.reportFields.subtitle"
                            importedFromAccountingSoftwareKey="workspace.reportFields.importedFromAccountingSoftware"
                            disableTitleKey="workspace.reportFields.disableReportFields"
                            disablePromptKey="workspace.reportFields.disableReportFieldsConfirmation"
                            addFieldKey="workspace.reportFields.addField"
                            createRoute={ROUTES.WORKSPACE_CREATE_REPORT_FIELD.getRoute(POLICY_ID)}
                            getSettingsRoute={ROUTES.WORKSPACE_REPORT_FIELDS_SETTINGS.getRoute}
                            upgradeFeatureAlias={CONST.UPGRADE_FEATURE_INTRO_MAPPING.reportFields.alias}
                            upgradeBackToRoute={ROUTES.WORKSPACE_REPORTS.getRoute(POLICY_ID)}
                            enableFields={jest.fn()}
                            openFieldsPage={jest.fn()}
                            policyFeature={CONST.POLICY.POLICY_FEATURE.REPORT_FIELDS}
                            syncErrorConnectionNames={CONST.POLICY.CONNECTIONS.ACCOUNTING_CONNECTION_NAMES}
                            switchSentryLabel={CONST.SENTRY_LABEL.WORKSPACE.REPORT_FIELDS.ENABLE_SWITCH}
                            rowSentryLabel={CONST.SENTRY_LABEL.WORKSPACE.REPORT_FIELDS.ROW}
                            addFieldSentryLabel={CONST.SENTRY_LABEL.WORKSPACE.REPORT_FIELDS.ADD_FIELD}
                        />
                    </ModalProvider>
                </PortalProvider>
            </ComposeProviders>,
        );
        await waitForBatchedUpdatesWithAct();

        const tree = screen.toJSON();
        const settingsLinkPath = findPathToNode(tree, (node) => node.type === 'View' && node.props.accessibilityLabel === 'QuickBooks Online settings');
        expect(settingsLinkPath).toBeDefined();

        const hasTextAncestor = settingsLinkPath?.slice(0, -1).some((ancestor) => ancestor.type === 'Text');
        expect(hasTextAncestor).toBe(false);
    });
});
