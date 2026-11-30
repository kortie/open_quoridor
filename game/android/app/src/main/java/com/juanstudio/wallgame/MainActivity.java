package com.juanstudio.wallgame;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** The splash stays at least this long so the logo is actually seen. */
    private static final long MIN_SPLASH_MS = 2000;

    private volatile boolean splashMinElapsed = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Must be installed before super.onCreate().
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splash.setKeepOnScreenCondition(() -> !splashMinElapsed);
        new Handler(Looper.getMainLooper()).postDelayed(() -> splashMinElapsed = true, MIN_SPLASH_MS);

        // App-local plugins must be registered before the bridge starts.
        registerPlugin(BillingPlugin.class);
        registerPlugin(ProximityPlugin.class);
        super.onCreate(savedInstanceState);

        keepContentOutOfSystemBars();
    }

    /**
     * Targeting API 35+ makes the app draw edge to edge on Android 15+, so the web view would
     * sit under the status and navigation bars. Pad the content by the bar and cutout insets
     * instead; the dark window background fills the bars. On older Android the insets reaching
     * the content are zero, so nothing changes there.
     */
    private void keepContentOutOfSystemBars() {
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        // Light icons on the dark background.
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
    }
}
