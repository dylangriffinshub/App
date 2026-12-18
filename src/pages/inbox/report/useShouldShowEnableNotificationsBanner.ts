import useOnyx from '@hooks/useOnyx';

import NotificationPermission from '@libs/Notification/notificationPermission';
import type {NotificationPermissionStatus} from '@libs/Notification/notificationPermission/types';

import ONYXKEYS from '@src/ONYXKEYS';
import type {Report} from '@src/types/onyx';

import type {OnyxEntry} from 'react-native-onyx';

import {useEffect, useState} from 'react';

function useShouldShowEnableNotificationsBanner(report: OnyxEntry<Report>, currentUserAccountID: number): boolean {
    const reportID = report?.reportID;
    const [hasDismissed] = useOnyx(ONYXKEYS.RAM_ONLY_HAS_DISMISSED_CONCIERGE_NOTIFICATION_BANNER);
    const [isEligibleByHistory = false] = useOnyx(ONYXKEYS.DERIVED.RAM_ONLY_CONCIERGE_NOTIFICATION_ELIGIBILITY, {
        selector: (eligibility) => !!currentUserAccountID && !!reportID && !!eligibility?.chatReportIDs[reportID] && !!eligibility?.acknowledgedAuthorIDs[currentUserAccountID],
    });
    const isEligibleForBanner = !hasDismissed && isEligibleByHistory;
    // Reserve the banner's space before the report list makes its initial scroll-to-end measurement.
    const [permissionStatus, setPermissionStatus] = useState<NotificationPermissionStatus>(() => NotificationPermission.getStatusSync());

    useEffect(() => {
        if (!isEligibleForBanner) {
            return;
        }
        let isMounted = true;
        const checkStatus = () => {
            NotificationPermission.getStatus().then((status) => {
                if (!isMounted) {
                    return;
                }
                setPermissionStatus(status);
            });
        };
        checkStatus();
        // Permission can change in the browser's site settings while the tab stays open, so re-probe on focus.
        const canListen = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
        if (canListen) {
            window.addEventListener('focus', checkStatus);
        }
        return () => {
            isMounted = false;
            if (canListen) {
                window.removeEventListener('focus', checkStatus);
            }
        };
    }, [isEligibleForBanner]);

    return isEligibleForBanner && permissionStatus === 'default';
}

export default useShouldShowEnableNotificationsBanner;
