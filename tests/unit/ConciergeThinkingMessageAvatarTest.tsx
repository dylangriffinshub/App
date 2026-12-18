import {render, screen} from '@testing-library/react-native';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {PersonalDetailsList} from '@src/types/onyx';

import React from 'react';
import {StyleSheet} from 'react-native';
import Onyx from 'react-native-onyx';
import Animated from 'react-native-reanimated';

import {createAdminRoom, createAnnounceRoom} from '../utils/collections/reports';
import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';

// Capture props passed to AccountAvatar (only rendered for non-Concierge agents).
let mockCapturedAvatarProps: Record<string, unknown> = {};

jest.mock('@components/Avatar/connected/AccountAvatar', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const {View} = require('react-native');
    return (props: Record<string, unknown>) => {
        mockCapturedAvatarProps = props;
        return <View testID="MockedAccountAvatar" />;
    };
});

// Concierge renders a branded Lottie animation instead of AccountAvatar; stub it so the test
// doesn't pull in Lottie and so we can assert it rendered.
jest.mock('@pages/home/report/ConciergeAnimatedAvatar', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const {View} = require('react-native');
    return () => <View testID="MockedConciergeAnimatedAvatar" />;
});

// The candidate agent set the room is processing for. Mutable so individual tests can switch between
// Concierge and a custom agent. `mock` prefix lets jest's hoist plugin reference it from the factory.
const conciergeAccountID = CONST.ACCOUNT_ID.CONCIERGE;
const customAgentAccountID = 424242;
let mockCandidateAgentIDs: number[] = [conciergeAccountID];
let mockReasoningHistory: Array<{reasoning: string; loopCount: number; timestamp: number}> = [];

// Mock the AgentZero context to render one bubble per candidate agent.
jest.mock('@pages/inbox/AgentZeroStatusContext', () => ({
    useAgentZeroStatus: () => ({
        candidateAgentIDs: mockCandidateAgentIDs,
    }),
}));

// Mock the per-agent indicator hook so the bubble is in the processing state and renders.
jest.mock('@hooks/useAgentZeroStatusIndicator', () => ({
    __esModule: true,
    default: () => ({
        isProcessing: true,
        reasoningHistory: mockReasoningHistory,
        statusLabel: 'Thinking...',
    }),
}));

// Mock useShouldSuppressConciergeIndicators to return false (don't suppress)
jest.mock('@hooks/useShouldSuppressConciergeIndicators', () => jest.fn(() => false));

// Suppress reanimated/lazy-asset warnings in test
jest.mock('@hooks/useLazyAsset', () => ({
    useMemoizedLazyExpensifyIcons: () => ({UpArrow: 'UpArrow', DownArrow: 'DownArrow'}),
}));

// Avoid loading the full ReportActionItemMessageHeaderSender
jest.mock('@pages/inbox/report/ReportActionItemMessageHeaderSender', () => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const {View} = require('react-native');
    return () => <View testID="MockedSender" />;
});

// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
const ConciergeThinkingMessage = require('@pages/home/report/ConciergeThinkingMessage').default;

const conciergeAvatarURL = 'https://d2k5nsl2zxldvw.cloudfront.net/images/icons/concierge_2022.png';
const adminPolicyID = '7777';
const adminRoomReportID = 9001;
const announceRoomReportID = 9003;

const mockAdminRoom = {...createAdminRoom(adminRoomReportID), policyID: adminPolicyID};
const mockAnnounceRoom = {...createAnnounceRoom(announceRoomReportID), policyID: adminPolicyID};

const personalDetails: PersonalDetailsList = {
    [conciergeAccountID]: {
        accountID: conciergeAccountID,
        displayName: 'Concierge',
        login: 'concierge@expensify.com',
        avatar: conciergeAvatarURL,
    },
    [customAgentAccountID]: {
        accountID: customAgentAccountID,
        displayName: 'Custom Agent',
        login: 'agent@expensify.com',
    },
};

beforeAll(() => {
    Onyx.init({keys: ONYXKEYS});
});

beforeEach(async () => {
    mockCapturedAvatarProps = {};
    mockCandidateAgentIDs = [conciergeAccountID];
    mockReasoningHistory = [];
    await Onyx.merge(ONYXKEYS.PERSONAL_DETAILS_LIST, personalDetails);
    await waitForBatchedUpdates();
});

afterEach(() => {
    Onyx.clear();
});

describe('ConciergeThinkingMessage avatar prop integration', () => {
    describe('Concierge bubble', () => {
        test('should render the animated avatar (not AccountAvatar) in admin room', () => {
            render(<ConciergeThinkingMessage reportID={mockAdminRoom.reportID} />);

            expect(screen.getByTestId('MockedConciergeAnimatedAvatar')).toBeTruthy();
            expect(screen.queryByTestId('MockedAccountAvatar')).toBeNull();
        });

        test('should render the animated avatar (not AccountAvatar) in announce room', () => {
            render(<ConciergeThinkingMessage reportID={mockAnnounceRoom.reportID} />);

            expect(screen.getByTestId('MockedConciergeAnimatedAvatar')).toBeTruthy();
            expect(screen.queryByTestId('MockedAccountAvatar')).toBeNull();
        });
    });

    describe('Custom agent bubble', () => {
        beforeEach(() => {
            mockCandidateAgentIDs = [customAgentAccountID];
        });

        test('should render AccountAvatar (not the Concierge animation)', () => {
            render(<ConciergeThinkingMessage reportID={mockAdminRoom.reportID} />);

            expect(screen.getByTestId('MockedAccountAvatar')).toBeTruthy();
            expect(screen.queryByTestId('MockedConciergeAnimatedAvatar')).toBeNull();
        });

        test('should pass accountID=agentAccountID to AccountAvatar', () => {
            render(<ConciergeThinkingMessage reportID={mockAdminRoom.reportID} />);

            expect(mockCapturedAvatarProps.accountID).toBe(customAgentAccountID);
        });
    });

    describe('Status label typography boundary', () => {
        const getStatusLabelWrapper = (labelNode: ReturnType<typeof screen.getByText>) => {
            let current = labelNode.parent;
            while (current && current.type !== Animated.View) {
                current = current.parent;
            }
            return current;
        };

        test.each([conciergeAccountID, customAgentAccountID])('renders status label with shared Text inside Animated.View for agent %s', (agentAccountID) => {
            mockCandidateAgentIDs = [agentAccountID];
            render(<ConciergeThinkingMessage reportID={mockAdminRoom.reportID} />);

            const statusLabel = screen.getByText('Thinking...');
            const wrapper = getStatusLabelWrapper(statusLabel);
            expect(statusLabel.props.allowFontScaling).toBe(false);
            expect(screen.UNSAFE_queryAllByType(Animated.Text)).toHaveLength(0);
            expect(StyleSheet.flatten(wrapper?.props.style)).toMatchObject({flexShrink: 1, opacity: 1});
        });

        test('keeps the reasoning disclosure toggle outside the fading status label wrapper', () => {
            mockCandidateAgentIDs = [customAgentAccountID];
            mockReasoningHistory = [{reasoning: 'Checking rules', loopCount: 1, timestamp: 1}];
            render(<ConciergeThinkingMessage reportID={mockAdminRoom.reportID} />);

            const statusLabel = screen.getByText('Thinking...');
            const wrapper = getStatusLabelWrapper(statusLabel);
            expect(statusLabel.props.allowFontScaling).toBe(false);
            expect(screen.UNSAFE_queryAllByType(Animated.Text)).toHaveLength(0);
            expect(StyleSheet.flatten(wrapper?.props.style)).toMatchObject({flexShrink: 1, opacity: 1});
            expect(wrapper?.children).toHaveLength(1);
            expect(screen.getByRole('button')).toBeTruthy();
        });
    });
});
