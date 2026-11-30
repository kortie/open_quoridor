package com.juanstudio.wallgame

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.util.Base64
import android.view.WindowManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import dev.proximity.core.api.ActionOutcome
import dev.proximity.core.api.ClientState
import dev.proximity.core.api.GameClient
import dev.proximity.core.api.Participant
import dev.proximity.core.api.Role
import dev.proximity.core.api.View
import dev.proximity.core.config.ProximityConfig
import dev.proximity.core.node.NodePlatform
import dev.proximity.core.node.ProximityNode
import dev.proximity.core.sensing.Bump
import dev.proximity.core.state.PeerRef
import dev.proximity.core.ux.RadioStatus
import dev.proximity.core.ux.Screen
import dev.proximity.core.ux.UiState
import dev.proximity.crypto.BouncyCastleCryptoBox
import dev.proximity.platform.AndroidBumpSensor
import dev.proximity.platform.AndroidClock
import dev.proximity.platform.AndroidRadio
import dev.proximity.platform.RadioCheck
import dev.proximity.platform.RadioState
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Bridge between the web app and the proximity library (docs/ble-multiplayer.md §5).
 *
 * Capacitor calls @PluginMethod on its own background thread, while ProximityNode must be
 * used from a single thread, so every node call is made on the main thread via [scope].
 *
 * Names sent to JS are written out explicitly: R8 renames classes in the release build, so
 * class names (simpleName) cannot be used as identifiers.
 *
 * Events: "ui" (lobby screens), "view" (the referee's view, base64), "participants" and
 * "clientState". [snapshot] returns the latest of each, for a page that subscribes late.
 */
@CapacitorPlugin(
    name = "Proximity",
    permissions = [
        Permission(
            alias = ProximityPlugin.NEARBY,
            strings = [
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_ADVERTISE,
                Manifest.permission.BLUETOOTH_CONNECT,
            ],
        ),
    ],
)
class ProximityPlugin : Plugin() {
    private val scope = MainScope()
    private var node: ProximityNode? = null
    private var jobs = emptyList<Job>()
    private var clock: AndroidClock? = null

    // Latest values, also returned by snapshot(). Main thread only.
    private var lastUi: JSObject? = null
    private var lastView: JSObject? = null
    private var lastParticipants: JSArray? = null
    private var lastClientState: JSObject? = null
    private var candidates = emptyList<PeerRef>()

    @PluginMethod
    fun isSupported(call: PluginCall) {
        val ret = JSObject()
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        when {
            adapter == null || !context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) -> {
                ret.put("supported", false)
                ret.put("reason", "no-ble")
            }
            // Only meaningful while Bluetooth is on; when it is off the lobby shows RadioProblem.
            adapter.isEnabled && !adapter.isMultipleAdvertisementSupported -> {
                ret.put("supported", false)
                ret.put("reason", "no-advertise")
            }
            else -> ret.put("supported", true)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun start(call: PluginCall) {
        val name = call.getString("displayName")
        scope.launch {
            val n = node ?: createNode().also { node = it }
            if (name != null) n.setDisplayName(name)
            call.resolve()
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        scope.launch {
            shutdown()
            call.resolve()
        }
    }

    /** One entry point for the lobby's UiActions (§5.1). Unknown types are rejected. */
    @PluginMethod
    fun dispatch(call: PluginCall) {
        val type = call.getString("type")
        scope.launch {
            val n = node ?: return@launch call.reject("not started")
            when (type) {
                "CreateRoom" -> n.createRoom()
                // "Press together" button, for phones lying on a table.
                "Bump" -> n.onBump(Bump(clock?.now() ?: 0L, MANUAL_BUMP_G))
                "Accept" -> n.accept()
                "Decline" -> n.decline()
                "Pick" -> {
                    val peer = candidates.getOrNull(call.getInt("index") ?: -1) ?: return@launch call.reject("bad index")
                    n.pick(peer)
                }
                "JoinWithCode" -> n.joinWithCode(call.getString("code") ?: return@launch call.reject("no code"))
                "AnswerCodeJoin" -> n.answerCodeJoin(
                    call.getInt("id") ?: return@launch call.reject("no id"),
                    call.getBoolean("accept", false) == true,
                )
                "Cancel" -> n.cancel()
                "Retry" -> n.retry()
                "Leave" -> n.leave()
                "EndSession" -> n.endSession()
                "TurnOnBluetooth" -> startActivity(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE))
                "OpenSettings" -> startActivity(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                )
                else -> return@launch call.reject("unknown type: $type")
            }
            call.resolve()
        }
    }

    /**
     * Sends a game action (base64). Resolves with the outcome name; "Rejected" carries the
     * referee's code. "NoSession" when not in a session.
     */
    @PluginMethod
    fun sendAction(call: PluginCall) {
        val data = call.getString("data")?.let { Base64.decode(it, Base64.NO_WRAP) } ?: return call.reject("no data")
        scope.launch { call.resolve(outcomeJson(node?.gameClient?.value?.sendAction(data))) }
    }

    /** Host only: the TS replay found an illegal move, so end the game with no winner (§3.1). */
    @PluginMethod
    fun voidGame(call: PluginCall) {
        scope.launch {
            call.resolve(outcomeJson(node?.gameClient?.value?.sendAction(byteArrayOf(QuoridorReferee.ACTION_VOID.toByte()))))
        }
    }

    @PluginMethod
    fun snapshot(call: PluginCall) {
        scope.launch {
            val ret = JSObject()
            lastUi?.let { ret.put("ui", it) }
            lastView?.let { ret.put("view", it) }
            // Same shape as the "participants" event.
            lastParticipants?.let { ret.put("participants", JSObject().put("list", it)) }
            lastClientState?.let { ret.put("clientState", it) }
            call.resolve(ret)
        }
    }

    override fun handleOnResume() {
        // Back from the settings screen or the permission dialog.
        scope.launch { node?.setRadio(radioStatus(RadioCheck.current(context))) }
    }

    override fun handleOnDestroy() {
        shutdown()
        scope.cancel()
    }

    private fun createNode(): ProximityNode {
        val config = ProximityConfig.fromYaml(context.assets.open(CONFIG_ASSET).bufferedReader().use { it.readText() })
        val clock = AndroidClock().also { this.clock = it }
        val radio = AndroidRadio(context, clock, scope, config.matching.attemptTimeoutMs)
        val platform = NodePlatform(
            ble = radio.ble,
            rendezvous = radio.rendezvous,
            sessionHost = radio.sessionHost,
            newSessionClient = radio::newSessionClient,
            bumpSensor = AndroidBumpSensor(context, config.bump.samplePeriodUs),
        )
        val n = ProximityNode(config, platform, BouncyCastleCryptoBox(), clock, scope, QuoridorReferee())
        n.selectRole(Role.Player) // no spectators in this game
        jobs = listOf(
            scope.launch { RadioCheck.observe(context).collect { n.setRadio(radioStatus(it)) } },
            scope.launch {
                n.ui.collect {
                    keepScreenOn(it.screen is Screen.InSession)
                    emit("ui", uiJson(it).also { j -> lastUi = j })
                }
            },
            scope.launch { n.gameClient.collectLatest { gc -> if (gc != null) followGame(gc) } },
            // Redraws countdowns (confirm timeout, reconnect grace).
            scope.launch {
                while (isActive) {
                    delay(TICK_MS)
                    n.refresh()
                }
            },
        )
        return n
    }

    /** Forwards one session's game data until the node replaces or drops the client. */
    private suspend fun followGame(gc: GameClient) = coroutineScope {
        lastView = null
        lastParticipants = null
        lastClientState = null
        launch { gc.views.collect { emit("view", viewJson(it).also { j -> lastView = j }) } }
        launch { gc.participants.collect { emit("participants", participantsJson(gc, it).also { j -> lastParticipants = j }) } }
        launch { gc.state.collect { emit("clientState", clientStateJson(it).also { j -> lastClientState = j }) } }
    }

    private fun emit(event: String, data: JSObject) = notifyListeners(event, data)

    private fun emit(event: String, data: JSArray) = notifyListeners(event, JSObject().put("list", data))

    /** Main thread only. */
    private fun shutdown() {
        jobs.forEach { it.cancel() }
        jobs = emptyList()
        node?.close()
        node = null
        clock = null
        candidates = emptyList()
        lastUi = null
        lastView = null
        lastParticipants = null
        lastClientState = null
        keepScreenOn(false)
    }

    /** The link can drop while the screen is off, so keep it on during a session (§5.2). */
    private fun keepScreenOn(on: Boolean) {
        val window = activity?.window ?: return
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun startActivity(intent: Intent) {
        activity?.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    private fun radioStatus(state: RadioState): RadioStatus = when (state) {
        RadioState.Ready, is RadioState.Failed -> RadioStatus.Ready
        RadioState.BluetoothOff -> RadioStatus.BluetoothOff
        RadioState.Unsupported -> RadioStatus.Unsupported
        // Capacitor remembers whether we asked: DENIED means "don't ask again" was chosen.
        is RadioState.PermissionMissing ->
            if (getPermissionState(NEARBY) == PermissionState.DENIED) RadioStatus.PermissionDeniedForever
            else RadioStatus.PermissionNeeded
    }

    private fun uiJson(state: UiState): JSObject {
        val screen = JSObject()
        when (val s = state.screen) {
            is Screen.NeedsName -> screen.put("type", "NeedsName").put("maxBytes", s.maxBytes)
            is Screen.RadioProblem -> screen.put("type", "RadioProblem").put("status", s.status.name)
            is Screen.Home -> screen.put("type", "Home").put("canCreateRoom", s.canCreateRoom)
            Screen.Searching -> screen.put("type", "Searching")
            is Screen.ManualPick -> {
                candidates = s.candidates.map { it.peer }
                screen.put("type", "ManualPick").put(
                    "candidates",
                    JSArray(s.candidates.mapIndexed { i, c -> JSObject().put("index", i).put("proximity", c.proximity.name).put("rssi", c.rssi) }),
                )
            }
            is Screen.Confirm -> screen.put("type", "Confirm")
                .put("peerName", s.peerName)
                .put("sas", s.sas)
                .put("remainingMs", s.remainingMs)
                .put("waitingForPeer", s.waitingForPeer)
            is Screen.CodeWaiting -> screen.put("type", "CodeWaiting").put("sas", s.sas)
            Screen.Joining -> screen.put("type", "Joining")
            is Screen.InSession -> screen.put("type", "InSession")
                .put("isHost", s.isHost)
                .put("pausedMs", s.paused?.remainingMs)
                .put("sessionCode", s.host?.sessionCode)
                .put(
                    "pendingCodeJoins",
                    JSArray(s.host?.pendingCodeJoins.orEmpty().map { JSObject().put("id", it.id).put("displayName", it.displayName).put("sas", it.sas) }),
                )
            is Screen.Failed -> screen.put("type", "Failed").put("reason", s.reason.name)
        }
        return JSObject()
            .put("screen", screen)
            .put("actions", JSArray(state.actions.map { it.name }))
    }

    private fun viewJson(v: View) = JSObject()
        .put("revision", v.revision)
        .put("data", Base64.encodeToString(v.data, Base64.NO_WRAP))

    private fun participantsJson(gc: GameClient, list: List<Participant>) = JSArray(
        list.map {
            JSObject()
                .put("id", it.id.value)
                .put("name", it.displayName)
                .put("role", it.role.name)
                .put("me", it.id == gc.me().id)
        },
    )

    private fun clientStateJson(s: ClientState): JSObject = when (s) {
        ClientState.Syncing -> JSObject().put("state", "syncing")
        ClientState.Live -> JSObject().put("state", "live")
        ClientState.Paused -> JSObject().put("state", "paused")
        is ClientState.Ended -> JSObject().put("state", "ended")
            .put("result", s.result?.let { Base64.encodeToString(it, Base64.NO_WRAP) })
    }

    private fun outcomeJson(o: ActionOutcome?): JSObject = when (o) {
        null -> JSObject().put("outcome", "NoSession")
        ActionOutcome.Accepted -> JSObject().put("outcome", "Accepted")
        is ActionOutcome.Rejected -> JSObject().put("outcome", "Rejected").put("code", o.code)
        ActionOutcome.NotAllowed -> JSObject().put("outcome", "NotAllowed")
        ActionOutcome.TooLarge -> JSObject().put("outcome", "TooLarge")
        ActionOutcome.RateLimited -> JSObject().put("outcome", "RateLimited")
        ActionOutcome.NotLive -> JSObject().put("outcome", "NotLive")
        ActionOutcome.Timeout -> JSObject().put("outcome", "Timeout")
    }

    companion object {
        const val NEARBY = "nearby"
        private const val MANUAL_BUMP_G = 3.0
        private const val CONFIG_ASSET = "proximity-default.yaml"
        private const val TICK_MS = 1000L
    }
}
