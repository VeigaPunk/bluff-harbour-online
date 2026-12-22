package io.github.veigapunk.bluffharbour;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewFeature;

import java.io.ByteArrayInputStream;
import java.util.regex.Pattern;

/**
 * One full-screen WebView showing the game's bundled web files at https://appassets.androidplatform.net/.
 *
 * Back is the page's to answer first (it closes a panel, returns to the menu before, or opens the table menu); what it
 * does not take, on the title or in a lobby, sends the app to the background like Home. Neither ever unloads the page,
 * so a live table is never dropped by a stray back press; the game's own buttons leave tables. A deep link while a table or lobby is live asks first.
 * While the page reports a lobby or table, {@link RoomService} keeps its connections alive after the player
 * switches apps (Android 15+ cuts a background app's network).
 */
public final class MainActivity extends Activity {
    private static final String ASSET_HOST = WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";
    private static final int OAK = 0xFF1A1210;
    /** Asked every two seconds: "kind code" (for example "host ABC234"), or "" when the page is not in a room. */
    private static final String ROOM_PROBE = "(function(){try{var g=window.__omGame;if(!g)return '';"
            + "var r=g.getRoom();return r.kind==='solo'?'':r.kind+' '+(r.code||'');}catch(e){return '';}})()";
    /** The probe's answer, kept only when it is a known room state. */
    private static final Pattern ROOM_STATE = Pattern.compile("^(host|guest) [A-Z2-9]{0,6}$");
    /** Longer than src/net.js needs to finish (or give up on) opening or joining a room. */
    private static final long SETTLE_MS = 90_000;

    /** Offers the page one Back press; true when the page used it. */
    private static final String BACK = "(function(){try{return window.__omGame.back()===true;}catch(e){return false;}})()";

    private WebView webView;
    private WebViewAssetLoader assets;
    private final Handler handler = new Handler(Looper.getMainLooper());
    /** The current "kind code", or "" when no service should run. */
    private String room = "";

    /** Whether the page's last answer named a room (also while the room's service could not start). */
    private boolean pageInRoom;
    /** When the activity stopped being visible (uptime ms), or 0 while it is visible. */
    private long hiddenSince;

    /**
     * Polls the page for its room every two seconds. It keeps running while the activity is in the background and the
     * page is in a room: that is exactly when the room's service has to be kept alive or stopped. A hidden page
     * outside a room cannot enter one, so once a join under way has settled the poll rests until {@link #onStart}.
     */
    private final Runnable watchRoom = new Runnable() {
        @Override
        public void run() {
            if (webView != null) webView.evaluateJavascript(ROOM_PROBE, MainActivity.this::onRoomState);
            boolean rest = hiddenSince != 0 && !pageInRoom && SystemClock.uptimeMillis() - hiddenSince > SETTLE_MS;
            if (!rest) handler.postDelayed(this, 2000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView = createWebView();
        setContentView(createRoot(webView));
        hideSystemBars();

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        String invite = Invite.roomCode(getIntent());
        if (Invite.MALFORMED.equals(invite)) refuseInvite();
        webView.loadUrl(pageUrl(invite));
    }

    /**
     * The WebView's parent. With the system bars hidden the window draws edge to edge, so Android no longer resizes it
     * for the soft keyboard (adjustResize): the root pads itself by the keyboard's height instead, so the page shrinks
     * above the keyboard and the focused name or code field stays in view.
     */
    private View createRoot(WebView view) {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(OAK);
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int keyboard = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.ime()).bottom : legacyKeyboard(insets);
            v.setPadding(0, 0, 0, keyboard);
            return insets;
        });
        return root;
    }

    @SuppressWarnings("deprecation")
    private static int legacyKeyboard(WindowInsets insets) {
        // Android 8-10 in immersive mode: the only bottom system window inset left is the keyboard.
        return insets.getSystemWindowInsetBottom();
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private WebView createWebView() {
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        WebView view = new WebView(this);
        view.setBackgroundColor(OAK);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);

        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setGeolocationEnabled(false);
        // The stage is a fixed 960x540 layout: the system font scale must not reflow it.
        s.setTextZoom(100);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, false);
        }

        // Injected before any of the page's scripts run, on every page load.
        view.addJavascriptInterface(new HostBridge(this), HostBridge.NAME);
        view.setWebChromeClient(new WebChromeClient());
        view.setWebViewClient(new GameClient());
        return view;
    }

    private final class GameClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!isAppAsset(url)) return null;
            WebResourceResponse response = assets.shouldInterceptRequest(url);
            // A missing bundled file is a 404 here, never a request to the real appassets host.
            return response != null ? response
                    : new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (isAppAsset(url)) return false;
            // Everything else leaves the app: a link the player tapped opens in the system browser; scripted
            // navigation elsewhere is dropped.
            if (request.isForMainFrame() && request.hasGesture()) openExternally(url);
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The renderer died (crash or memory pressure): start over with a fresh WebView.
            if (view == webView) {
                webView = null;
                if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
                view.destroy();
                recreate();
            }
            return true;
        }
    }

    private static boolean isAppAsset(Uri url) {
        return "https".equals(url.getScheme()) && ASSET_HOST.equals(url.getHost());
    }

    private void openExternally(Uri url) {
        String scheme = url.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
    }

    private static String pageUrl(String room) {
        return room == null || room.isEmpty() ? START_URL : START_URL + "?room=" + room;
    }

    private void refuseInvite() {
        Toast.makeText(this, R.string.bad_invite, Toast.LENGTH_LONG).show();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String room = Invite.roomCode(intent);
        if (room == null || webView == null) return;
        if (room.isEmpty()) {
            refuseInvite();
            return;
        }
        // Ask the page whether a table or lobby is live before replacing it.
        String probe = "(function(){try{var g=window.__omGame;if(!g)return 'idle';var r=g.getRoom();"
                + "if(r.kind!=='solo')return r.code==='" + room + "'?'same':'busy';"
                + "var s=g.getState().screen;return s==='table'||s==='result'?'busy':'idle';}catch(e){return 'busy';}})()";
        webView.evaluateJavascript(probe, state -> {
            if (webView == null || isFinishing()) return;
            if ("\"same\"".equals(state)) return;
            if ("\"idle\"".equals(state)) {
                webView.loadUrl(pageUrl(room));
                return;
            }
            new AlertDialog.Builder(this)
                    .setTitle(getString(R.string.switch_title, room))
                    .setMessage(R.string.switch_text)
                    .setPositiveButton(R.string.switch_join, (d, w) -> { if (webView != null) webView.loadUrl(pageUrl(room)); })
                    .setNegativeButton(R.string.switch_stay, null)
                    .show();
        });
    }

    /**
     * The page's answer to {@link #ROOM_PROBE}: a JSON string literal, an empty string or null. The value holds only
     * [a-z A-Z0-9 ], so stripping the quotes is the whole decode.
     */
    private void onRoomState(String json) {
        if (webView == null || isFinishing()) return;
        String state = json != null && json.length() >= 2
                && json.charAt(0) == '"' && json.charAt(json.length() - 1) == '"'
                ? json.substring(1, json.length() - 1) : "";
        if (!ROOM_STATE.matcher(state).matches()) state = "";
        pageInRoom = !state.isEmpty();
        if (state.equals(room)) return;
        if (state.isEmpty()) {
            room = "";
            RoomService.stop(this);
            // Out of a room the renderer may lose its priority while the app is not visible.
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
            return;
        }
        int space = state.indexOf(' ');
        // If Android blocked the start (backgrounded before the first poll), the room stays unset and the next poll
        // retries. The renderer stays important either way: the page is in a room and must not be frozen first.
        room = RoomService.update(this, state.substring(0, space), state.substring(space + 1)) ? state : "";
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
    }

    private void goBack() {
        if (webView == null) {
            moveTaskToBack(true);
            return;
        }
        webView.evaluateJavascript(BACK, taken -> {
            if (!"true".equals(taken) && !isFinishing()) moveTaskToBack(true);
        });
    }

    // Lint cannot see that newer versions are served by the callback registered in onCreate.
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // Android 12L and older; 13+ uses the OnBackInvokedCallback registered in onCreate.
        goBack();
    }

    private void hideSystemBars() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController c = window.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            legacyImmersive(window.getDecorView());
        }
    }

    @SuppressWarnings("deprecation")
    private static void legacyImmersive(View decor) {
        decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onStart() {
        super.onStart();
        hiddenSince = 0;
        handler.removeCallbacks(watchRoom);
        handler.post(watchRoom);
    }

    @Override
    protected void onStop() {
        hiddenSince = SystemClock.uptimeMillis();
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        // Hides the page (visibilitychange), which pauses the game's music; timers keep running so a hosted
        // table keeps answering its guests for as long as Android lets the app run.
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(watchRoom);
        RoomService.stop(this);
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
