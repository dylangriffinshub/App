import type * as NetworkStateModule from '@libs/NetworkState';
import type PusherModule from '@libs/Pusher/types';

import CONFIG from '@src/CONFIG';
import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';

import type {NetInfoState, NetInfoWifiState} from '@react-native-community/netinfo';

import {NetInfoStateType} from '@react-native-community/netinfo';
import Onyx from 'react-native-onyx';

import type {Pusher as MockedPusherType} from '../../__mocks__/@pusher/pusher-websocket-react-native/index';
import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';

let netInfoListener: ((state: NetInfoState) => void) | null = null;

jest.mock('@react-native-community/netinfo', () => ({
    NetInfoStateType: {wifi: 'wifi'},
    addEventListener: jest.fn((cb: (state: NetInfoState) => void) => {
        netInfoListener = cb;
        return () => {
            netInfoListener = null;
        };
    }),
    configure: jest.fn(),
    refresh: jest.fn(() => Promise.resolve()),
    fetch: jest.fn(),
}));

function fireNetInfoState(overrides: Partial<NetInfoWifiState>) {
    if (!netInfoListener) {
        throw new Error('NetInfo listener not registered');
    }
    netInfoListener({
        isConnected: true,
        isInternetReachable: true,
        type: NetInfoStateType.wifi,
        details: {
            isConnectionExpensive: false,
            ssid: null,
            bssid: null,
            strength: null,
            ipAddress: null,
            subnet: null,
            frequency: null,
            linkSpeed: null,
            rxLinkSpeed: null,
            txLinkSpeed: null,
        },
        ...overrides,
    });
}

describe('Pusher network recovery on native', () => {
    let NetworkState: typeof NetworkStateModule;
    let Pusher: PusherModule;
    let PusherConnectionManager: {init: () => void};
    let MockedPusher: typeof MockedPusherType;

    async function setup() {
        jest.resetModules();
        netInfoListener = null;

        NetworkState = require<typeof NetworkStateModule>('@libs/NetworkState');
        Pusher = require<{default: PusherModule}>('@libs/Pusher').default;
        PusherConnectionManager = require<{default: {init: () => void}}>('@libs/PusherConnectionManager').default;
        MockedPusher = require<{Pusher: typeof MockedPusherType}>('../../__mocks__/@pusher/pusher-websocket-react-native/index').Pusher;

        // Wait for getEnvironment().then(() => queueMicrotask(configureAndSubscribe))
        await jest.runAllTimersAsync();
        await waitForBatchedUpdates();
    }

    async function initPusherSession() {
        PusherConnectionManager.init();
        const initialization = Pusher.init({appKey: CONFIG.PUSHER.APP_KEY, cluster: CONFIG.PUSHER.CLUSTER});
        await jest.runAllTimersAsync();
        await initialization;
    }

    afterEach(async () => {
        Pusher?.disconnect();
        await Onyx.set(ONYXKEYS.NETWORK, {shouldForceOffline: false});
        await waitForBatchedUpdates();
        jest.restoreAllMocks();
    });

    it('reports didLoseRadio=true when OS radio drops and later recovers, then resets it for subsequent recoveries', async () => {
        await setup();
        const listener = jest.fn();
        NetworkState.onReachabilityConfirmed(listener);

        fireNetInfoState({isConnected: true, isInternetReachable: true});
        expect(listener).not.toHaveBeenCalled();

        // Device radio turns off and back on
        fireNetInfoState({isConnected: false, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: null});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(listener).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenLastCalledWith({didLoseRadio: true});

        // Subsequent non-radio outage recovery should not carry over stale radio-loss state
        fireNetInfoState({isConnected: true, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener).toHaveBeenLastCalledWith({didLoseRadio: false});
    });

    it('reconnects the native Pusher socket after radio loss even if it still reports CONNECTED (half-open zombie socket)', async () => {
        await setup();
        await initPusherSession();
        const socket = MockedPusher.getInstance();
        socket.connectionState = CONST.PUSHER.STATE.CONNECTED;
        const disconnectSpy = jest.spyOn(socket, 'disconnect');
        const connectSpy = jest.spyOn(socket, 'connect');

        fireNetInfoState({isConnected: true, isInternetReachable: true});
        fireNetInfoState({isConnected: false, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: null});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(connectSpy).toHaveBeenCalledTimes(1);
    });

    it.each([CONST.PUSHER.STATE.DISCONNECTED, 'RECONNECTING'])('reconnects the native Pusher socket on non-radio recovery when socket state is %s', async (state) => {
        await setup();
        await initPusherSession();
        const socket = MockedPusher.getInstance();
        socket.connectionState = state;
        const disconnectSpy = jest.spyOn(socket, 'disconnect');
        const connectSpy = jest.spyOn(socket, 'connect');

        fireNetInfoState({isConnected: true, isInternetReachable: true});
        fireNetInfoState({isConnected: true, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(connectSpy).toHaveBeenCalledTimes(1);
    });

    it('does not tear down a healthy CONNECTED socket when Troubleshooter force-offline turns off', async () => {
        await setup();
        await initPusherSession();
        const socket = MockedPusher.getInstance();
        socket.connectionState = CONST.PUSHER.STATE.CONNECTED;
        const disconnectSpy = jest.spyOn(socket, 'disconnect');
        const connectSpy = jest.spyOn(socket, 'connect');

        fireNetInfoState({isConnected: true, isInternetReachable: true});
        NetworkState.setForceOffline(true);
        fireNetInfoState({isConnected: true, isInternetReachable: true});
        NetworkState.setForceOffline(false);
        // Simulate NetInfo.refresh() resolving with reachable state
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(disconnectSpy).not.toHaveBeenCalled();
        expect(connectSpy).not.toHaveBeenCalled();
    });

    it('replaces the reachability listener on repeated PusherConnectionManager.init calls so recovery reconnects once', async () => {
        await setup();
        await initPusherSession();
        PusherConnectionManager.init();
        PusherConnectionManager.init();
        const socket = MockedPusher.getInstance();
        socket.connectionState = CONST.PUSHER.STATE.CONNECTED;
        const disconnectSpy = jest.spyOn(socket, 'disconnect');
        const connectSpy = jest.spyOn(socket, 'connect');

        fireNetInfoState({isConnected: false, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(connectSpy).toHaveBeenCalledTimes(1);
    });

    it('safely ignores recovery when Pusher has not been initialized or was disconnected', async () => {
        await setup();
        PusherConnectionManager.init();

        expect(() => {
            fireNetInfoState({isConnected: false, isInternetReachable: false});
            fireNetInfoState({isConnected: true, isInternetReachable: true});
        }).not.toThrow();

        await initPusherSession();
        const socket = MockedPusher.getInstance();
        const disconnectSpy = jest.spyOn(socket, 'disconnect');
        const connectSpy = jest.spyOn(socket, 'connect');
        Pusher.disconnect();
        disconnectSpy.mockClear();
        connectSpy.mockClear();

        fireNetInfoState({isConnected: false, isInternetReachable: false});
        fireNetInfoState({isConnected: true, isInternetReachable: true});

        expect(disconnectSpy).not.toHaveBeenCalled();
        expect(connectSpy).not.toHaveBeenCalled();
    });
});
