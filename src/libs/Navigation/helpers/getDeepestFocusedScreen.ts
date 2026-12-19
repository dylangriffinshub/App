import {isRecord} from '@libs/ObjectUtils';

import type {NavigationRoute} from '@navigation/types';

import type {NavigationState, PartialState} from '@react-navigation/native';

type FocusedScreen = {
    name: string;
    params?: Record<string, unknown>;
};

/**
 * Recursively get the deepest focused screen name from the navigation state.
 * Unlike findFocusedRoute, this also handles the case where the nested navigator
 * hasn't been mounted yet and the target screen is in params instead of state.
 */
function getDeepestFocusedScreen(route: NavigationRoute | NavigationState | PartialState<NavigationState> | undefined): FocusedScreen | undefined {
    if (!route) {
        return undefined;
    }

    // NavigationState case - has routes array
    if ('routes' in route && Array.isArray(route.routes)) {
        // When routes array is just one item, the index key is omitted
        let focusedRoute = route.routes[0];
        if ('index' in route && typeof route.index === 'number') {
            focusedRoute = route.routes[route.index];
        }
        return getDeepestFocusedScreen(focusedRoute);
    }

    // Route with nested state case
    if ('state' in route && route.state) {
        return getDeepestFocusedScreen(route.state);
    }

    // Route with params.screen case (initial navigation before nested navigator mounts)
    if ('params' in route && isRecord(route.params) && 'screen' in route.params) {
        const params = route.params;
        if (params.screen) {
            // A link that repeats `screen` parses it as an array, which names no screen, so no screen is focused.
            if (typeof params.screen !== 'string') {
                return undefined;
            }
            const nestedParams = isRecord(params.params) ? params.params : undefined;
            return getDeepestFocusedScreen({name: params.screen, params: nestedParams});
        }
    }

    // Leaf route - return the route data
    if ('name' in route) {
        const params = 'params' in route && isRecord(route.params) ? route.params : undefined;
        return {name: route.name, params};
    }

    return undefined;
}

export type {FocusedScreen};
export default getDeepestFocusedScreen;
