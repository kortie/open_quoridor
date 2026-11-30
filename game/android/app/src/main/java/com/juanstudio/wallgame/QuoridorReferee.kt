package com.juanstudio.wallgame

import dev.proximity.core.api.ActionResult
import dev.proximity.core.api.GameDescriptor
import dev.proximity.core.api.GameHostContext
import dev.proximity.core.api.JoinDecision
import dev.proximity.core.api.LeaveReason
import dev.proximity.core.api.Participant
import dev.proximity.core.api.Role
import dev.proximity.core.interfaces.GameModule
import kotlin.random.Random

/**
 * Host-side referee for a BLE game (docs/ble-multiplayer.md §4). Runs only on the host
 * device, one call at a time on the library's host loop.
 *
 * It checks only what it can check without the rules: seat, turn, code range, walls left,
 * a wall on an occupied anchor and the goal row. Adjacency, jumps, walls in the way and the
 * path rule are checked by the TS rules on every device as they replay the move log (§3.1).
 *
 * Coordinates are canonical: the side that moves first (firstSeat, "S") starts on row 0 and
 * heads for row 8, the same as engine P1.
 */
class QuoridorReferee(private val random: Random = Random.Default) : GameModule {
    override fun descriptor() = GameDescriptor(
        gameId = GAME_ID,
        gameVersion = NET_RULES_VERSION,
        minCompatibleVersion = NET_RULES_VERSION,
        minPlayers = 2,
        maxPlayers = 2,
        allowSpectators = false,
    )

    /** Seat 0 is the host (the library joins the host first). A seat stays null once vacated. */
    private val seats = arrayOfNulls<Participant>(2)

    /** True once a guest has taken seat 1. Nobody else may join after that (no seat swapping). */
    private var seated = false

    private var status = STATUS_WAITING
    private var endReason = END_NONE
    private var winnerSeat = NO_SEAT
    private var firstSeat = 0
    private var rematch = 0
    private var gameNo = 0
    private val plies = ByteArray(MAX_PLIES)
    private var plyCount = 0

    // Board, indexed by side: 0 = S (firstSeat), 1 = N.
    private val pawn = IntArray(2)
    private val wallsLeft = IntArray(2)

    /** Anchors (row*8+col) holding a wall of either orientation. */
    private var anchors = 0L

    override fun onJoinRequest(role: Role, displayName: String): JoinDecision =
        if (role != Role.Player || seated) JoinDecision.Refuse(REFUSE_SEATS_FULL) else JoinDecision.Admit

    override fun onJoin(ctx: GameHostContext, participant: Participant) {
        if (participant.role != Role.Player) return
        when {
            seats[0] == null && !seated && gameNo == 0 -> seats[0] = participant
            seats[1] == null && !seated -> {
                seats[1] = participant
                seated = true
                firstSeat = random.nextInt(2)
                newGame()
            }
        }
        ctx.publishViews()
    }

    override fun onAction(ctx: GameHostContext, sender: Participant, action: ByteArray): ActionResult {
        val seat = seatOf(sender) ?: return ActionResult.Rejected(REJECT_NOT_SEATED)
        if (action.isEmpty()) return ActionResult.Rejected(REJECT_BAD_CODE)
        val result = when (action[0].toInt()) {
            ACTION_MOVE -> if (action.size == 2) move(seat, action[1].toInt() and 0xFF) else ActionResult.Rejected(REJECT_BAD_CODE)
            ACTION_RESIGN -> if (status == STATUS_PLAYING) finish(END_RESIGN, 1 - seat) else ActionResult.Rejected(REJECT_GAME_OVER)
            ACTION_REMATCH -> requestRematch(seat)
            ACTION_REMATCH_CANCEL -> if (status == STATUS_OVER) {
                rematch = rematch and (1 shl seat).inv()
                ActionResult.Accepted
            } else ActionResult.Rejected(REJECT_GAME_OVER)
            ACTION_VOID -> when {
                seat != 0 -> ActionResult.Rejected(REJECT_NOT_HOST)
                status != STATUS_PLAYING -> ActionResult.Rejected(REJECT_GAME_OVER)
                else -> finish(END_VOID, NO_SEAT)
            }
            else -> ActionResult.Rejected(REJECT_BAD_CODE)
        }
        if (result == ActionResult.Accepted) ctx.publishViews()
        return result
    }

    private fun move(seat: Int, code: Int): ActionResult {
        if (status != STATUS_PLAYING) return ActionResult.Rejected(REJECT_GAME_OVER)
        if (seat != seatToMove()) return ActionResult.Rejected(REJECT_NOT_YOUR_TURN)
        val side = sideOf(seat)
        when (code) {
            in 0..80 -> {
                if (code == pawn[0] || code == pawn[1]) return ActionResult.Rejected(REJECT_BAD_CODE)
                pawn[side] = code
            }
            in 81..208 -> {
                if (wallsLeft[side] <= 0) return ActionResult.Rejected(REJECT_NO_WALLS)
                val bit = 1L shl ((code - 81) % 64)
                if (anchors and bit != 0L) return ActionResult.Rejected(REJECT_WALL_TAKEN)
                anchors = anchors or bit
                wallsLeft[side]--
            }
            else -> return ActionResult.Rejected(REJECT_BAD_CODE)
        }
        plies[plyCount++] = code.toByte()
        val row = pawn[side] / 9
        when {
            side == 0 && row == 8 || side == 1 && row == 0 -> finish(END_GOAL, seat)
            plyCount >= MAX_PLIES -> finish(END_PLY_LIMIT, NO_SEAT)
        }
        return ActionResult.Accepted
    }

    private fun requestRematch(seat: Int): ActionResult {
        if (status != STATUS_OVER) return ActionResult.Rejected(REJECT_GAME_OVER)
        // The other player has left: a rematch can never start.
        if (seats[1 - seat] == null) return ActionResult.Rejected(REJECT_NOT_SEATED)
        rematch = rematch or (1 shl seat)
        if (rematch == 0b11) {
            firstSeat = 1 - firstSeat
            newGame()
        }
        return ActionResult.Accepted
    }

    override fun viewFor(participant: Participant): ByteArray {
        val v = ByteArray(HEADER_BYTES + plyCount)
        v[0] = VIEW_FORMAT.toByte()
        v[1] = status.toByte()
        v[2] = endReason.toByte()
        v[3] = winnerSeat.toByte()
        v[4] = firstSeat.toByte()
        v[5] = (seatOf(participant) ?: NO_SEAT).toByte()
        v[6] = rematch.toByte()
        v[7] = (gameNo shr 8).toByte()
        v[8] = gameNo.toByte()
        v[9] = (plyCount shr 8).toByte()
        v[10] = plyCount.toByte()
        plies.copyInto(v, HEADER_BYTES, 0, plyCount)
        return v
    }

    override fun onTimer(ctx: GameHostContext, token: String) = Unit

    override fun onLeave(ctx: GameHostContext, participant: Participant, reason: LeaveReason) {
        val seat = seatOf(participant) ?: return
        seats[seat] = null
        rematch = 0
        if (status == STATUS_PLAYING) {
            when (reason) {
                // Leaving on purpose is resigning, whoever's turn it is (§4.6).
                LeaveReason.Left, LeaveReason.Kicked -> finish(END_RESIGN, 1 - seat)
                // Lost and never came back within the grace period: the side to move forfeits,
                // whichever device dropped (D4; neither device can tell which one did).
                LeaveReason.Disconnected -> finish(END_FORFEIT, 1 - seatToMove())
            }
        } else if (status == STATUS_WAITING) {
            status = STATUS_OVER
            endReason = END_VOID
        }
        ctx.publishViews()
    }

    override fun onSessionEnd() {
        seats.fill(null)
    }

    private fun newGame() {
        status = STATUS_PLAYING
        endReason = END_NONE
        winnerSeat = NO_SEAT
        rematch = 0
        gameNo = (gameNo + 1) and 0xFFFF
        plyCount = 0
        pawn[0] = 4
        pawn[1] = 8 * 9 + 4
        wallsLeft[0] = WALLS_PER_SIDE
        wallsLeft[1] = WALLS_PER_SIDE
        anchors = 0L
    }

    private fun finish(reason: Int, winner: Int): ActionResult {
        status = STATUS_OVER
        endReason = reason
        winnerSeat = winner
        return ActionResult.Accepted
    }

    private fun seatToMove() = if (plyCount % 2 == 0) firstSeat else 1 - firstSeat

    private fun sideOf(seat: Int) = if (seat == firstSeat) 0 else 1

    private fun seatOf(p: Participant): Int? = when (p.id) {
        seats[0]?.id -> 0
        seats[1]?.id -> 1
        else -> null
    }

    companion object {
        const val GAME_ID = "com.juanstudio.wallgame"

        /** Bump whenever the rules or the wire format change; older apps cannot join. */
        const val NET_RULES_VERSION = 1

        const val VIEW_FORMAT = 1
        const val HEADER_BYTES = 11

        /** The game is drawn when it reaches this many plies (§4.4). */
        const val MAX_PLIES = 500
        const val WALLS_PER_SIDE = 10
        const val NO_SEAT = 0xFF

        const val STATUS_WAITING = 0
        const val STATUS_PLAYING = 1
        const val STATUS_OVER = 2

        const val END_NONE = 0
        const val END_GOAL = 1
        const val END_RESIGN = 2
        const val END_FORFEIT = 3
        const val END_VOID = 4
        const val END_PLY_LIMIT = 5

        const val ACTION_MOVE = 0x01
        const val ACTION_RESIGN = 0x02
        const val ACTION_REMATCH = 0x03
        const val ACTION_REMATCH_CANCEL = 0x04

        /** Host only: the TS replay found an illegal move, end the game with no winner. */
        const val ACTION_VOID = 0x05

        const val REFUSE_SEATS_FULL = 1

        const val REJECT_NOT_YOUR_TURN = 1
        const val REJECT_BAD_CODE = 2
        const val REJECT_NO_WALLS = 3
        const val REJECT_WALL_TAKEN = 4
        const val REJECT_GAME_OVER = 5
        const val REJECT_NOT_SEATED = 6
        const val REJECT_NOT_HOST = 7
    }
}
