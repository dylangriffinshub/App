import {createContext, useContext} from 'react';

const NOOP_RELEASE = () => {};
const NOOP_REGISTER_FREEZE_HANDLER = () => NOOP_RELEASE;

type ScreenFreezeContextType = {
    /**
     * Register a freeze defer — signals that this component has cleanup work
     * (e.g., keyboard shortcut unsubscribing) that must run before the screen is frozen.
     * When any defers are registered, ScreenFreezeWrapper delays freezing by one frame
     * so cleanup can execute first.
     * Returns an unregister function.
     */
    registerFreezeDefer: () => () => void;

    /**
     * Hold native screen freezing while a finite pending startup/readiness step completes
     * (e.g. deferred report attributes compute), so a covered screen does not freeze on a
     * loading placeholder before its initial data is ready.
     * Returns an idempotent release function.
     */
    registerFreezeHold: () => () => void;
};

const ScreenFreezeContext = createContext<ScreenFreezeContextType>({
    registerFreezeDefer: NOOP_REGISTER_FREEZE_HANDLER,
    registerFreezeHold: NOOP_REGISTER_FREEZE_HANDLER,
});

function useScreenFreezeContext() {
    return useContext(ScreenFreezeContext);
}

export default ScreenFreezeContext;
export {NOOP_REGISTER_FREEZE_HANDLER, useScreenFreezeContext};
