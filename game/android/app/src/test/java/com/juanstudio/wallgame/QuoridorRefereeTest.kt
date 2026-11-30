package com.juanstudio.wallgame

import com.juanstudio.wallgame.QuoridorReferee.Companion as R
import dev.proximity.core.api.ActionResult
import dev.proximity.core.api.GameHostContext
import dev.proximity.core.api.JoinDecision
import dev.proximity.core.api.LeaveReason
import dev.proximity.core.api.Participant
import dev.proximity.core.api.ParticipantId
import dev.proximity.core.api.Role
import dev.proximity.core.api.Target
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** The referee on its own, with a stand-in host context (docs/ble-multiplayer.md §4.5, §4.6). */
class QuoridorRefereeTest {
    private class Ctx : GameHostContext {
        var publishes = 0
        override fun participants() = emptyList<Participant>()
        override fun publishViews() { publishes++ }
        override fun sendEvent(to: Target, event: ByteArray) = Unit
        override fun now() = 0L
        override fun schedule(delayMs: Long, token: String) = Unit
        override fun cancel(token: String) = Unit
        override fun kick(participant: Participant, code: Int) = Unit
        override fun endSession(result: ByteArray?) = Unit
    }

    private val host = Participant(ParticipantId(1), Role.Player, "host")
    private val guest = Participant(ParticipantId(2), Role.Player, "guest")
    private val ctx = Ctx()

    /** A started game; [firstSeat] is whichever seat the seeded random picked. */
    private fun started(seed: Int = 1): QuoridorReferee = QuoridorReferee(Random(seed)).apply {
        onJoin(ctx, host)
        onJoin(ctx, guest)
    }

    private fun QuoridorReferee.view(p: Participant = host) = viewFor(p)
    private fun QuoridorReferee.firstSeat() = view()[4].toInt()
    private fun QuoridorReferee.seatP(seat: Int) = if (seat == 0) host else guest

    /** The player to move first (side S, row 0 → row 8) and the other one. */
    private fun QuoridorReferee.south() = seatP(firstSeat())
    private fun QuoridorReferee.north() = seatP(1 - firstSeat())

    private fun move(code: Int) = byteArrayOf(R.ACTION_MOVE.toByte(), code.toByte())
    private fun cell(r: Int, c: Int) = r * 9 + c
    private fun hWall(r: Int, c: Int) = 81 + r * 8 + c
    private fun vWall(r: Int, c: Int) = 145 + r * 8 + c

    private fun QuoridorReferee.act(p: Participant, bytes: ByteArray) = onAction(ctx, p, bytes)

    private fun rejected(code: Int, result: ActionResult) {
        assertTrue("expected Rejected($code), got $result", result is ActionResult.Rejected && result.code == code)
    }

    private fun accepted(result: ActionResult) = assertEquals(ActionResult.Accepted, result)

    private fun u16(v: ByteArray, at: Int) = ((v[at].toInt() and 0xFF) shl 8) or (v[at + 1].toInt() and 0xFF)

    @Test
    fun waitsForTheSecondPlayerThenStarts() {
        val r = QuoridorReferee(Random(1))
        r.onJoin(ctx, host)
        val waiting = r.view()
        assertEquals(R.VIEW_FORMAT, waiting[0].toInt())
        assertEquals(R.STATUS_WAITING, waiting[1].toInt())
        assertEquals(0, waiting[5].toInt())
        r.onJoin(ctx, guest)
        val v = r.view(guest)
        assertEquals(R.STATUS_PLAYING, v[1].toInt())
        assertEquals(R.NO_SEAT, v[3].toInt() and 0xFF)
        assertEquals(1, v[5].toInt())
        assertEquals(1, u16(v, 7))
        assertEquals(0, u16(v, 9))
        assertEquals(R.HEADER_BYTES, v.size)
    }

    @Test
    fun firstSeatComesFromTheRandomSource() {
        val seen = (0 until 20).map { started(it).firstSeat() }.toSet()
        assertEquals(setOf(0, 1), seen)
    }

    @Test
    fun refusesSpectatorsAndAThirdPlayer() {
        val r = QuoridorReferee()
        assertTrue(r.onJoinRequest(Role.Spectator, "x") is JoinDecision.Refuse)
        assertEquals(JoinDecision.Admit, r.onJoinRequest(Role.Player, "x"))
        r.onJoin(ctx, host)
        r.onJoin(ctx, guest)
        assertEquals(JoinDecision.Refuse(R.REFUSE_SEATS_FULL), r.onJoinRequest(Role.Player, "x"))
        // Still refused after the guest leaves: seats are never handed to someone new.
        r.onLeave(ctx, guest, LeaveReason.Left)
        assertEquals(JoinDecision.Refuse(R.REFUSE_SEATS_FULL), r.onJoinRequest(Role.Player, "x"))
    }

    @Test
    fun turnOrderAndTheMoveLog() {
        val r = started()
        val s = r.south()
        val n = r.north()
        rejected(R.REJECT_NOT_YOUR_TURN, r.act(n, move(cell(7, 4))))
        accepted(r.act(s, move(cell(1, 4))))
        rejected(R.REJECT_NOT_YOUR_TURN, r.act(s, move(cell(2, 4))))
        accepted(r.act(n, move(hWall(3, 3))))
        val v = r.view()
        assertEquals(2, u16(v, 9))
        assertEquals(cell(1, 4), v[11].toInt() and 0xFF)
        assertEquals(hWall(3, 3), v[12].toInt() and 0xFF)
        assertEquals("both players get the same log", v.drop(6).toList(), r.view(guest).drop(6).toList())
    }

    @Test
    fun rejectsBadCodes() {
        val r = started()
        val s = r.south()
        rejected(R.REJECT_BAD_CODE, r.act(s, byteArrayOf()))
        rejected(R.REJECT_BAD_CODE, r.act(s, byteArrayOf(R.ACTION_MOVE.toByte())))
        rejected(R.REJECT_BAD_CODE, r.act(s, move(209)))
        rejected(R.REJECT_BAD_CODE, r.act(s, move(255)))
        rejected(R.REJECT_BAD_CODE, r.act(s, byteArrayOf(0x7F)))
        rejected(R.REJECT_BAD_CODE, r.act(s, move(cell(0, 4)))) // onto itself
        rejected(R.REJECT_BAD_CODE, r.act(s, move(cell(8, 4)))) // onto the other pawn
        val stranger = Participant(ParticipantId(9), Role.Player, "x")
        rejected(R.REJECT_NOT_SEATED, r.act(stranger, move(cell(1, 4))))
        assertEquals(0, u16(r.view(), 9))
    }

    @Test
    fun wallAnchorsAndWallsLeft() {
        val r = started()
        val s = r.south()
        val n = r.north()
        accepted(r.act(s, move(hWall(2, 2))))
        rejected(R.REJECT_WALL_TAKEN, r.act(n, move(hWall(2, 2))))
        rejected(R.REJECT_WALL_TAKEN, r.act(n, move(vWall(2, 2)))) // crossing at the same anchor
        accepted(r.act(n, move(vWall(5, 5))))
        // S uses its other nine walls (anchors on rows 0, 4 and 6, away from the ones above).
        val anchors = listOf(0 to 0, 0 to 2, 0 to 4, 0 to 6, 4 to 0, 4 to 2, 6 to 0, 6 to 2, 6 to 4)
        var northCol = 4
        for ((row, col) in anchors) {
            accepted(r.act(s, move(hWall(row, col))))
            northCol = if (northCol == 4) 3 else 4
            accepted(r.act(n, move(cell(8, northCol))))
        }
        rejected(R.REJECT_NO_WALLS, r.act(s, move(hWall(2, 6))))
        accepted(r.act(s, move(cell(1, 4))))
    }

    @Test
    fun reachingTheGoalRowWins() {
        val r = started()
        val s = r.south()
        val n = r.north()
        for (row in 1..7) {
            accepted(r.act(s, move(cell(row, 4))))
            accepted(r.act(n, move(cell(8, if (row % 2 == 1) 3 else 4))))
        }
        accepted(r.act(s, move(cell(8, 4)))) // N ended on (8,3)
        val v = r.view()
        assertEquals(R.STATUS_OVER, v[1].toInt())
        assertEquals(R.END_GOAL, v[2].toInt())
        assertEquals(r.firstSeat(), v[3].toInt())
        rejected(R.REJECT_GAME_OVER, r.act(n, move(cell(7, 3))))
        rejected(R.REJECT_GAME_OVER, r.act(n, byteArrayOf(R.ACTION_RESIGN.toByte())))
    }

    @Test
    fun northWinsOnRowZero() {
        val r = started()
        val s = r.south()
        val n = r.north()
        // S shuffles sideways on row 0; N walks down column 0, away from S.
        for (row in 7 downTo 0) {
            accepted(r.act(s, move(cell(0, if (row % 2 == 1) 5 else 4))))
            accepted(r.act(n, move(cell(row, 0))))
        }
        val v = r.view()
        assertEquals(R.END_GOAL, v[2].toInt())
        assertEquals(1 - r.firstSeat(), v[3].toInt())
    }

    @Test
    fun resignAndRematchSwapTheFirstSeat() {
        val r = started()
        val first = r.firstSeat()
        rejected(R.REJECT_GAME_OVER, r.act(host, byteArrayOf(R.ACTION_REMATCH.toByte())))
        accepted(r.act(guest, byteArrayOf(R.ACTION_RESIGN.toByte())))
        var v = r.view()
        assertEquals(R.END_RESIGN, v[2].toInt())
        assertEquals(0, v[3].toInt())

        accepted(r.act(host, byteArrayOf(R.ACTION_REMATCH.toByte())))
        assertEquals(0b01, r.view()[6].toInt())
        accepted(r.act(host, byteArrayOf(R.ACTION_REMATCH_CANCEL.toByte())))
        assertEquals(0, r.view()[6].toInt())
        accepted(r.act(host, byteArrayOf(R.ACTION_REMATCH.toByte())))
        accepted(r.act(guest, byteArrayOf(R.ACTION_REMATCH.toByte())))
        v = r.view()
        assertEquals(R.STATUS_PLAYING, v[1].toInt())
        assertEquals(1 - first, v[4].toInt())
        assertEquals(0, v[6].toInt())
        assertEquals(2, u16(v, 7))
        assertEquals(0, u16(v, 9))
        // The board is fresh: walls placed last game are gone.
        accepted(r.act(r.south(), move(hWall(0, 0))))
    }

    @Test
    fun drawAtThePlyLimit() {
        val r = started()
        val s = r.south()
        val n = r.north()
        var ply = 0
        while (ply < R.MAX_PLIES) {
            accepted(r.act(s, move(cell(0, if (ply % 4 == 0) 3 else 4))))
            accepted(r.act(n, move(cell(8, if (ply % 4 == 0) 3 else 4))))
            ply += 2
        }
        val v = r.view()
        assertEquals(R.STATUS_OVER, v[1].toInt())
        assertEquals(R.END_PLY_LIMIT, v[2].toInt())
        assertEquals(R.NO_SEAT, v[3].toInt() and 0xFF)
        assertEquals(R.MAX_PLIES, u16(v, 9))
        assertEquals(R.HEADER_BYTES + R.MAX_PLIES, v.size)
    }

    @Test
    fun leavingOnPurposeIsResigningEvenOnTheOtherTurn() {
        val r = started()
        val leaver = r.north() // not N's turn
        r.onLeave(ctx, leaver, LeaveReason.Left)
        val v = r.view(r.south())
        assertEquals(R.END_RESIGN, v[2].toInt())
        assertEquals(1 - (if (leaver == host) 0 else 1), v[3].toInt())
        rejected(R.REJECT_NOT_SEATED, r.act(r.south(), byteArrayOf(R.ACTION_REMATCH.toByte())))
    }

    @Test
    fun disconnectForfeitsTheSideToMove() {
        // Whoever's turn it is at seat level loses: guest to move → host wins; host to move →
        // guest wins, even though the guest is the one that dropped (D4).
        val cases = mutableSetOf<Int>()
        for (seed in 0 until 20) {
            val r = started(seed)
            val toMove = r.firstSeat()
            cases += toMove
            r.onLeave(ctx, guest, LeaveReason.Disconnected)
            val v = r.view()
            assertEquals(R.END_FORFEIT, v[2].toInt())
            assertEquals(1 - toMove, v[3].toInt())
        }
        assertEquals(setOf(0, 1), cases)

        // Also after an odd number of plies.
        val r = started()
        accepted(r.act(r.south(), move(cell(1, 4))))
        r.onLeave(ctx, guest, LeaveReason.Disconnected)
        assertEquals(r.firstSeat(), r.view()[3].toInt())
    }

    @Test
    fun leavingAfterTheGameKeepsTheResult() {
        val r = started()
        accepted(r.act(host, byteArrayOf(R.ACTION_RESIGN.toByte())))
        accepted(r.act(guest, byteArrayOf(R.ACTION_REMATCH.toByte())))
        r.onLeave(ctx, guest, LeaveReason.Disconnected)
        val v = r.view()
        assertEquals(R.END_RESIGN, v[2].toInt())
        assertEquals(1, v[3].toInt())
        assertEquals("rematch requests are dropped", 0, v[6].toInt())
    }

    @Test
    fun onlyTheHostCanVoid() {
        val r = started()
        val void = byteArrayOf(R.ACTION_VOID.toByte())
        rejected(R.REJECT_NOT_HOST, r.act(guest, void))
        accepted(r.act(host, void))
        val v = r.view()
        assertEquals(R.END_VOID, v[2].toInt())
        assertEquals(R.NO_SEAT, v[3].toInt() and 0xFF)
        rejected(R.REJECT_GAME_OVER, r.act(host, void))
    }

    @Test
    fun viewsArePublishedOnEveryChange() {
        val r = started()
        val before = ctx.publishes
        accepted(r.act(r.south(), move(cell(1, 4))))
        assertEquals(before + 1, ctx.publishes)
        rejected(R.REJECT_NOT_YOUR_TURN, r.act(r.south(), move(cell(2, 4))))
        assertEquals("a rejected action changes nothing", before + 1, ctx.publishes)
    }
}
