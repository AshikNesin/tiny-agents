package groot.mobile

import groot.mobile.data.attempt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AttemptTest {
    @Test
    fun `a call that works gives its value`() {
        assertEquals("ok", attempt { "ok" }.getOrNull())
    }

    @Test
    fun `a call that fails gives the failure, not a crash`() {
        val failed = attempt<String> { throw IllegalStateException("The server said no.") }
        assertEquals("The server said no.", failed.exceptionOrNull()?.message)
        assertEquals("fallback", failed.getOrDefault("fallback"))
    }

    @Test
    fun `a cancelled call stops the work after it`() = runTest {
        val never = CompletableDeferred<String>()
        val after = mutableListOf<String>()
        val job = launch {
            val result = attempt { never.await() }
            after += "went on with ${result.getOrDefault("the fallback")}"
        }
        runCurrent()
        job.cancel()
        runCurrent()
        assertTrue(job.isCancelled)
        assertEquals(emptyList<String>(), after)
    }
}
