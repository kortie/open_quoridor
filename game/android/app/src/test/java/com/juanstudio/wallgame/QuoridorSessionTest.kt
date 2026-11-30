package com.juanstudio.wallgame

import com.juanstudio.wallgame.QuoridorReferee.Companion as R
import dev.proximity.core.api.ActionOutcome
import dev.proximity.core.api.ClientState
import dev.proximity.core.api.Role
import dev.proximity.core.config.ProximityConfig
import dev.proximity.core.game.SessionGameClient
import dev.proximity.core.host.GameHost
import dev.proximity.core.router.HostInbox
import dev.proximity.core.router.SessionClient
import dev.proximity.core.router.SessionRouter
import dev.proximity.core.session.JoinOutcome
import dev.proximity.core.session.JoinRequest
import dev.proximity.core.session.SessionManager
import dev.proximity.crypto.BouncyCastleCryptoBox
import dev.proximity.testing.FakeClientTransport
import dev.proximity.testing.FakeClock
import dev.proximity.testing.FakeSessionNetwork
import dev.proximity.testing.contract.GameContractKit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.random.Random

/**
 * The referee inside a real library session (host + guest over the fake network, real
 * crypto), with the app's own config file (docs/ble-multiplayer.md §8).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class QuoridorSessionTest {
    private val config = ProximityConfig.fromYaml(File("src/main/assets/proximity-default.yaml").readText())
    private val crypto = BouncyCastleCryptoBox()

    private fun TestScope.scope() = CoroutineScope(backgroundScope.coroutineContext + UnconfinedTestDispatcher(testScheduler))

    @Test
    fun contractKit() = runTest {
        val violations = GameContractKit(QuoridorReferee(Random(7)), config, crypto, scope()).run(steps = 40) { _, step ->
            // A mix of legal and illegal input: pawn shuffles, walls, junk, resign, rematch.
            when (step % 10) {
                7 -> byteArrayOf(0x7F)
                8 -> byteArrayOf(R.ACTION_RESIGN.toByte())
                9 -> byteArrayOf(R.ACTION_REMATCH.toByte())
                else -> byteArrayOf(R.ACTION_MOVE.toByte(), (step * 37 % 209).toByte())
            }
        }
        // The kit always seats two players besides the host; this game has room for one guest.
        val expected = violations.filter { it.startsWith("합류 실패") }
        assertEquals("exactly the third player is refused: $violations", 1, expected.size)
        assertEquals(emptyList<String>(), violations - expected.toSet())
    }

    private class Dev(val game: SessionGameClient, val transport: FakeClientTransport?, val client: SessionClient?) {
        val states = mutableListOf<ClientState>()
        val view get() = game.latestView!!.data
    }

    private inner class Env(val scope: CoroutineScope, val referee: QuoridorReferee) {
        val clock = FakeClock()
        val net = FakeSessionNetwork()
        val sessions = SessionManager(config.session, clock, crypto)
        val session = sessions.create(Role.Player, "host")
        val hostT = net.host()
        val router = SessionRouter(config, hostT, HostInbox(clock), sessions, crypto, clock, scope)
        val gameHost = GameHost(config, referee, clock)
        lateinit var host: Dev
        lateinit var guest: Dev

        suspend fun start() {
            hostT.open(session.sessionTag, ByteArray(0))
            router.start()
            host = watch(Dev(gameHost.attachHost(router, sessions, scope) as SessionGameClient, null, null))
            val nonce = crypto.randomBytes(16)
            val ticket = sessions.issueToken(nonce, Role.Player)!!
            val transport = net.client()
            val sc = SessionClient(config, transport, crypto, clock, scope)
            guest = watch(Dev(SessionGameClient(config, sc, clock, scope), transport, sc))
            val d = referee.descriptor()
            val outcome = sc.join(ticket, JoinRequest(nonce, Role.Player, "guest", d.gameId, d.gameVersion))
            assertTrue("guest joins: $outcome", outcome is JoinOutcome.Joined)
        }

        private fun watch(d: Dev) = d.also {
            scope.launch(start = CoroutineStart.UNDISPATCHED) { d.game.state.collect { s -> d.states += s } }
        }

        fun toMove(): Dev {
            val v = host.view
            val plies = ((v[9].toInt() and 0xFF) shl 8) or (v[10].toInt() and 0xFF)
            val seat = if (plies % 2 == 0) v[4].toInt() else 1 - v[4].toInt()
            return if (seat == 0) host else guest
        }
    }

    private fun move(code: Int) = byteArrayOf(R.ACTION_MOVE.toByte(), code.toByte())

    @Test
    fun bothDevicesSeeTheSameGame() = runTest {
        val e = Env(scope(), QuoridorReferee(Random(3))).apply { start() }
        assertEquals(R.STATUS_PLAYING, e.host.view[1].toInt())
        assertEquals("seat 0 is the host", 0, e.host.view[5].toInt())
        assertEquals(1, e.guest.view[5].toInt())

        // A few plies from both sides: south walks up column 4, north places walls.
        val south = e.toMove()
        val north = if (south === e.host) e.guest else e.host
        assertEquals(ActionOutcome.Accepted, south.game.sendAction(move(1 * 9 + 4)))
        assertEquals(ActionOutcome.Accepted, north.game.sendAction(move(81 + 3 * 8 + 3)))
        val wrongTurn = north.game.sendAction(move(145))
        assertTrue(wrongTurn is ActionOutcome.Rejected && wrongTurn.code == R.REJECT_NOT_YOUR_TURN)
        assertEquals(ActionOutcome.Accepted, south.game.sendAction(move(2 * 9 + 4)))

        for (d in listOf(e.host, e.guest)) {
            assertArrayEquals("view contract", e.referee.viewFor(d.game.me()), d.view)
        }
        assertArrayEquals("same log on both devices", e.host.view.copyOfRange(6, e.host.view.size), e.guest.view.copyOfRange(6, e.guest.view.size))
        assertEquals(3, e.guest.view[10].toInt())
    }

    @Test
    fun guestThatNeverReturnsForfeitsBySideToMove() = runTest {
        val e = Env(scope(), QuoridorReferee(Random(3))).apply { start() }
        val toMoveSeat = if (e.toMove() === e.host) 0 else 1

        // A short drop within the grace period changes nothing.
        e.net.disconnect(e.net.linkOf(e.guest.transport!!))
        e.clock.advanceBy(config.session.joinRetryBackoffMs * 2)
        assertEquals(R.STATUS_PLAYING, e.host.view[1].toInt())
        assertEquals(R.STATUS_PLAYING, e.guest.view[1].toInt())

        // Now the guest is gone for good (app killed, out of range).
        e.net.acceptingConnections = false
        e.net.disconnect(e.net.linkOf(e.guest.transport!!))
        e.clock.advanceBy(config.session.clientReconnectMs + config.transport.keepaliveMs)
        val v = e.host.view
        assertEquals(R.STATUS_OVER, v[1].toInt())
        assertEquals(R.END_FORFEIT, v[2].toInt())
        assertEquals("the side to move loses (D4)", 1 - toMoveSeat, v[3].toInt())
    }

    @Test
    fun guestLeavingIsResigning() = runTest {
        val e = Env(scope(), QuoridorReferee(Random(3))).apply { start() }
        // The guest taps "leave" (ProximityNode.leave → SessionClient.leave): the host sees
        // onLeave(Left) and the guest loses, whoever's turn it was.
        e.guest.client!!.leave()
        e.clock.advanceBy(100)
        val v = e.host.view
        assertEquals(R.END_RESIGN, v[2].toInt())
        assertEquals(0, v[3].toInt())
        assertEquals(1, e.router.participants().size)
    }

    @Test
    fun hostResignsBeforeLeavingSoTheGuestSeesTheWin() = runTest {
        val e = Env(scope(), QuoridorReferee(Random(3))).apply { start() }
        // What the app does when the host taps "leave": resign, wait for Accepted, then end.
        assertEquals(ActionOutcome.Accepted, e.host.game.sendAction(byteArrayOf(R.ACTION_RESIGN.toByte())))
        e.gameHost.end(null)
        e.clock.advanceBy(100)
        val v = e.guest.view
        assertEquals(R.END_RESIGN, v[2].toInt())
        assertEquals(1, v[3].toInt())
        assertTrue("guest session ended: ${e.guest.states}", e.guest.states.last() is ClientState.Ended)
    }
}
