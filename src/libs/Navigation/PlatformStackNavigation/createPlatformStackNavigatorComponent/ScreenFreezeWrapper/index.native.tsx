import AlwaysPaintedView from '@components/AlwaysPaintedView';

import type NonTopScreenWrapperProps from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigatorComponent/nonTopScreenWrapperTypes';

import {useLayoutEffect, useState} from 'react';
import {Freeze} from 'react-freeze';

import ScreenFreezeContext, {NOOP_REGISTER_FREEZE_HANDLER} from './ScreenFreezeContext';

// Delay freezing long enough for screen transition and modal/popover dismiss
// animations to complete. On mobile, freezing a screen while an animation
// is still in flight (e.g. a popover closing or a swipe-back gesture finishing)
// blocks React rendering and can cause the app to become unresponsive.
const FREEZE_DELAY_MS = 500;

function ScreenFreezeWrapper({isScreenBlurred, children}: NonTopScreenWrapperProps) {
    const [frozen, setFrozen] = useState(false);
    const [freezeHoldCount, setFreezeHoldCount] = useState(0);

    const registerFreezeHold = () => {
        let released = false;
        setFreezeHoldCount((count) => count + 1);
        return () => {
            if (released) {
                return;
            }
            released = true;
            setFreezeHoldCount((count) => Math.max(0, count - 1));
        };
    };

    const contextValue = {
        registerFreezeDefer: NOOP_REGISTER_FREEZE_HANDLER,
        registerFreezeHold,
    };

    // Decouple the Suspense render task so it won't be interrupted by React's concurrent mode
    // and stuck in an infinite loop
    useLayoutEffect(() => {
        // When unfreezing or while a freeze hold is active, always apply immediately so
        // the screen stays up to date instead of freezing on a transient loading state.
        if (!isScreenBlurred || freezeHoldCount > 0) {
            // Synchronous unfreeze is intentional; early exit prevents infinite loops since
            // neither dependency changes as a result of this setState.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setFrozen(false);
            return;
        }

        let rafID: number;
        // Wait for FREEZE_DELAY_MS, then schedule the state update after the next
        // frame paint so transitional UI states are fully flushed before suspending.
        const id = setTimeout(() => {
            rafID = requestAnimationFrame(() => setFrozen(true));
        }, FREEZE_DELAY_MS);
        return () => {
            clearTimeout(id);
            cancelAnimationFrame(rafID);
        };
    }, [isScreenBlurred, freezeHoldCount]);

    return (
        <ScreenFreezeContext.Provider value={contextValue}>
            <Freeze freeze={frozen}>
                <AlwaysPaintedView>{children}</AlwaysPaintedView>
            </Freeze>
        </ScreenFreezeContext.Provider>
    );
}

export default ScreenFreezeWrapper;
