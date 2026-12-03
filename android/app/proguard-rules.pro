# The page calls these by name through window.BluffHarbourHost.
-keepclassmembers class io.github.veigapunk.bluffharbour.HostBridge {
    @android.webkit.JavascriptInterface <methods>;
}
