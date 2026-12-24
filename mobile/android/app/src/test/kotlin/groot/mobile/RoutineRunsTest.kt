package groot.mobile

import groot.mobile.data.api.RoutineRunStatus
import groot.mobile.feature.chat.firstShown
import groot.mobile.feature.chat.runStatusWord
import groot.mobile.feature.chat.runsSummary
import org.junit.Assert.assertEquals
import org.junit.Test

class RoutineRunsTest {
    private val name = "Process emails from key senders"

    @Test
    fun `one run reads its outcome and time`() {
        assertEquals("$name · sent you a message · 05:16", runsSummary(listOf(routineRun("a", name, 0))).text)
        assertEquals("$name · needs you · 05:01", runsSummary(listOf(routineRun("a", name, 15, status = "needs_you"))).text)
    }

    @Test
    fun `back-to-back runs fold into a count with the problems called out`() {
        val runs = (0 until 24).map { routineRun("r$it", name, 360L - it * 15) } +
            routineRun("f", name, 2, status = "failed") +
            routineRun("b1", name, 1, status = "needs_you") +
            routineRun("b2", name, 0, status = "needs_you")
        val summary = runsSummary(runs)
        assertEquals("$name · ran 27× · last 05:16 · 1 failed · 2 need you", summary.text)
        assertEquals(1, summary.failed)
        assertEquals(2, summary.blocked)
    }

    @Test
    fun `a run whose outcome the app does not know is called out, not lost in the count`() {
        fun folded(vararg statuses: String) = runsSummary(statuses.mapIndexed { i, status -> routineRun("r$i", name, i * 15L, status = status) }).text
        assertEquals("$name · ran 3× · last 05:16 · 1 failed · 2 unknown", folded("failed", "timed_out", "timed_out"))
        assertEquals("$name · ran 3× · last 05:16 · 1 unknown", folded("delivered", "timed_out", "delivered"))
        assertEquals("$name · ran 2× · last 05:16 · 1 needs you · 1 unknown", folded("needs_you", "timed_out"))
    }

    @Test
    fun `runs of several routines are counted by routine`() {
        val summary = runsSummary(listOf(routineRun("a", name, 30), routineRun("b", "Morning summary", 5, status = "needs_you")))
        assertEquals("2 schedules · ran 2× · last 05:11 · 1 needs you", summary.text)
    }

    @Test
    fun `status words match the web client`() {
        assertEquals(
            listOf("sent you a message", "nothing new", "needs you", "failed", "skipped", "cancelled"),
            listOf("delivered", "quiet", "needs_you", "failed", "skipped", "cancelled").map { runStatusWord(RoutineRunStatus.of(it)) },
        )
    }

    @Test
    fun `the short list keeps the newest five and every problem`() {
        val newestFirst = (0 until 24).map { i ->
            routineRun("r$i", name, i * 15L, status = mapOf(8 to "failed", 12 to "timed_out", 16 to "needs_you")[i] ?: "delivered")
        }
        assertEquals(listOf("r0", "r1", "r2", "r3", "r4", "r8", "r12", "r16"), firstShown(newestFirst).map { it.id })
    }
}
