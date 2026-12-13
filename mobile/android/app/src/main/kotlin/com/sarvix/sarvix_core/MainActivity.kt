package com.sarvix.sarvix_core

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// FlutterFragmentActivity is required by local_auth (biometric prompt).
// The "sarvix/secure_screen" channel blocks screenshots and the recent-apps
// preview while Vault and My IDs screens are open.
// The "sarvix/entry" channel passes sarvix:// links (widget, Quick Settings
// tile, other apps) to the app (docs/adr/0018).
class MainActivity : FlutterFragmentActivity() {
    private var entry: MethodChannel? = null
    private var initialLink: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        initialLink = linkOf(intent)
        super.onCreate(savedInstanceState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        linkOf(intent)?.let { entry?.invokeMethod("open", it) }
    }

    private fun linkOf(intent: Intent?): String? =
        intent?.data?.takeIf { it.scheme == "sarvix" }?.toString()

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sarvix/secure_screen")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "set" -> {
                        if (call.arguments == true) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                        } else {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                        }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        entry = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "sarvix/entry").also {
            it.setMethodCallHandler { call, result ->
                when (call.method) {
                    "initial" -> {
                        result.success(initialLink)
                        initialLink = null
                    }
                    else -> result.notImplemented()
                }
            }
        }
    }
}
