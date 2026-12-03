package io.github.veigapunk.bluffharbour;

import android.content.Intent;
import android.net.Uri;

import java.util.Locale;
import java.util.regex.Pattern;

/** Reads a room code from an invite link: bluffharbour://join?room=CODE or the public site with ?room=CODE. */
final class Invite {
    /** The format src/net.js newRoomCode() produces: six characters, no 0/O or 1/I/L. */
    private static final Pattern CODE = Pattern.compile("[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}");
    private static final Uri SITE = Uri.parse(BuildConfig.PUBLIC_URL);
    private static final String SITE_HOST = SITE.getHost();
    private static final String SITE_PATH = SITE.getPath().replaceAll("/+$", "");

    /** Returned for an invite link whose room code is missing or malformed. */
    static final String MALFORMED = "";

    private Invite() {}

    /**
     * The room code carried by a VIEW intent: the code itself, {@link #MALFORMED} for a broken invite, or null when
     * the intent is not an invite (a plain launch, or the public site without ?room=).
     */
    static String roomCode(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri uri = intent.getData();
        if (uri == null || !uri.isHierarchical()) return uri == null ? null : MALFORMED;
        String scheme = uri.getScheme(), host = uri.getHost();
        String room;
        try {
            room = uri.getQueryParameter("room");
        } catch (RuntimeException e) {
            return MALFORMED;
        }
        if ("bluffharbour".equals(scheme) && "join".equals(host)) return normalize(room);
        if ("https".equals(scheme) && SITE_HOST.equalsIgnoreCase(host) && onSite(uri.getPath())) {
            return room == null ? null : normalize(room);
        }
        return MALFORMED;
    }

    private static boolean onSite(String path) {
        return path != null && (path.equals(SITE_PATH) || path.startsWith(SITE_PATH + "/"));
    }

    private static String normalize(String room) {
        if (room == null) return MALFORMED;
        String code = room.trim().toUpperCase(Locale.ROOT);
        return CODE.matcher(code).matches() ? code : MALFORMED;
    }
}
