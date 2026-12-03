package io.github.veigapunk.bluffharbour;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps a live lobby or table connected while the player is briefly in another app.
 *
 * Android 15 and later block a background app's network and freeze the app a few seconds after it stops being
 * visible, which drops the host's PeerJS signalling socket and every guest's WebRTC link. A foreground service is
 * exempt from both. {@link MainActivity} starts it while the page reports a room and stops it when the room ends.
 */
public final class RoomService extends Service {
    private static final String EXTRA_KIND = "kind";
    private static final String EXTRA_CODE = "code";
    private static final String CHANNEL = "room";
    private static final int NOTIFICATION_ID = 1;

    /**
     * Starts or updates the service for the given room ("host" or "guest" and its code). Returns false when Android
     * refused the start (the app is already in the background without an exemption, or the permission is missing);
     * the caller leaves the room unset and its next poll retries.
     */
    static boolean update(Context context, String kind, String code) {
        Intent intent = new Intent(context, RoomService.class)
                .putExtra(EXTRA_KIND, kind)
                .putExtra(EXTRA_CODE, code);
        try {
            context.startForegroundService(intent);
            return true;
        } catch (IllegalStateException | SecurityException e) {
            // ForegroundServiceStartNotAllowedException is an IllegalStateException (Android 12+).
            return false;
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, RoomService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String kind = intent == null ? null : intent.getStringExtra(EXTRA_KIND);
        String code = intent == null ? null : intent.getStringExtra(EXTRA_CODE);
        if (!("host".equals(kind) || "guest".equals(kind)) || code == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        createNotificationChannel();
        Notification notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher_monochrome)
                .setContentTitle(getString("host".equals(kind) ? R.string.room_host : R.string.room_guest, code))
                .setContentText(getString(R.string.room_text))
                .setCategory(Notification.CATEGORY_SERVICE)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(PendingIntent.getActivity(this, 0,
                        new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.room_channel),
                NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    /** Android 15's foreground service timeout; specialUse never reaches it, but stop rather than linger if it does. */
    @Override
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
