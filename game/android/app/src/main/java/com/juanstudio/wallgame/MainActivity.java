package com.juanstudio.wallgame;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import androidx.core.splashscreen.SplashScreen;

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
        super.onCreate(savedInstanceState);
    }
}
