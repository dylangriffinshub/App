import {useProductTrainingContext} from '@components/ProductTrainingContext';

import useBeforeRemove from '@hooks/useBeforeRemove';

import {dismissProductTraining} from '@libs/actions/Welcome';

import CONST from '@src/CONST';

import {useEffect, useRef} from 'react';

/**
 * The tooltip on the workspace menu's Connections item telling users their integrations moved there. Reaching
 * Connections, or leaving the page it was first shown on, counts as dismissing it, so it only shows once.
 */
function useConnectionsMovedTooltip(shouldShow: boolean, activeRoute: string | undefined, isOnConnectionsPage: boolean, isWorkspacesTabFocused: boolean) {
    const shownOnRouteRef = useRef<string | undefined>(undefined);
    const {shouldShowProductTrainingTooltip, hideProductTrainingTooltip, renderProductTrainingTooltip} = useProductTrainingContext(
        CONST.PRODUCT_TRAINING_TOOLTIP_NAMES.CONNECTIONS_MOVED,
        shouldShow,
        {
            onDismiss: () => {
                shownOnRouteRef.current = undefined;
            },
        },
    );

    useEffect(() => {
        if (shouldShowProductTrainingTooltip && isOnConnectionsPage) {
            shownOnRouteRef.current = undefined;
            dismissProductTraining(CONST.PRODUCT_TRAINING_TOOLTIP_NAMES.CONNECTIONS_MOVED);
            return;
        }
        if (shouldShowProductTrainingTooltip && !shownOnRouteRef.current) {
            shownOnRouteRef.current = activeRoute;
        }
        const shownOnRoute = shownOnRouteRef.current;
        if (!shownOnRoute || (shownOnRoute === activeRoute && isWorkspacesTabFocused)) {
            return;
        }
        shownOnRouteRef.current = undefined;
        dismissProductTraining(CONST.PRODUCT_TRAINING_TOOLTIP_NAMES.CONNECTIONS_MOVED);
    }, [activeRoute, isOnConnectionsPage, isWorkspacesTabFocused, shouldShowProductTrainingTooltip]);

    // Going back from the workspace removes the page without changing the route seen above
    useBeforeRemove(() => {
        if (!shownOnRouteRef.current) {
            return;
        }
        shownOnRouteRef.current = undefined;
        dismissProductTraining(CONST.PRODUCT_TRAINING_TOOLTIP_NAMES.CONNECTIONS_MOVED);
    });

    const hideTooltip = () => {
        shownOnRouteRef.current = undefined;
        hideProductTrainingTooltip();
    };

    return {shouldShowTooltip: shouldShowProductTrainingTooltip && !isOnConnectionsPage, hideTooltip, renderTooltipContent: renderProductTrainingTooltip};
}

export default useConnectionsMovedTooltip;
