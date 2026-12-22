package groot.mobile

import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.Notices
import groot.mobile.data.api.TaskWait
import groot.mobile.feature.manage.loadWaits
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LocalNotices
import groot.mobile.ui.components.NoticeHost
import groot.mobile.ui.components.ResourceViewModel
import groot.mobile.ui.components.Sheet
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.IOException

@RunWith(AndroidJUnit4::class)
class ResourceViewModelTest {
    @get:Rule
    val compose = createComposeRule()

    private val notices = Notices()

    @Test
    fun `the same button tapped twice runs once, and stays busy until the list is fresh`() {
        val reloads = mutableListOf(CompletableDeferred("old"), CompletableDeferred<String>())
        var next = 0
        val resource = ResourceViewModel(notices) { reloads[next++].await() }
        compose.waitForIdle()
        var saves = 0
        resource.act("save", "Could not save.") { saves++ }
        resource.act("save", "Could not save.") { saves++ }
        compose.waitForIdle()
        assertEquals(1, saves)
        assertEquals(setOf("save"), resource.pending.value)
        reloads[1].complete("new")
        compose.waitForIdle()
        assertEquals(emptySet<String>(), resource.pending.value)
        assertEquals(Loadable.Ready("new"), resource.state.value)
    }

    @Test
    fun `a slow earlier load never replaces a newer one`() {
        val loads = listOf(CompletableDeferred<String>(), CompletableDeferred<String>())
        var next = 0
        val resource = ResourceViewModel(notices) { loads[next++].await() }
        compose.waitForIdle()
        resource.refresh()
        compose.waitForIdle()
        loads[1].complete("newer")
        compose.waitForIdle()
        loads[0].complete("older")
        compose.waitForIdle()
        assertEquals(Loadable.Ready("newer"), resource.state.value)
    }

    @Test
    fun `a save that fails does not close the form`() {
        val resource = ResourceViewModel(notices) { "list" }
        var closed = false
        resource.act("save", "Could not save.", done = { closed = true }) { throw IOException("No connection.") }
        compose.waitForIdle()
        assertEquals(false, closed)
        assertEquals(emptySet<String>(), resource.pending.value)
    }

    @Test
    fun `an error shows inside an open sheet, and a second one replaces the first at once`() {
        compose.setContent {
            GrootTheme {
                CompositionLocalProvider(LocalNotices provides notices) {
                    Sheet(onDismiss = {}) { Text("Form") }
                }
            }
        }
        compose.onNodeWithText("Form").assertIsDisplayed()
        compose.runOnIdle { notices.show("First problem") }
        compose.onNodeWithText("First problem").assertIsDisplayed()
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { notices.show("Second problem") }
        compose.mainClock.advanceTimeBy(1_000)
        compose.onNodeWithText("Second problem").assertIsDisplayed()
    }

    @Test
    fun `one task whose thread fails keeps its last card and does not hide the others`() = runBlocking {
        val approval = TaskWait.Approval(1, "send_email", "To: Sam")
        val fresh = TaskWait.Approval(2, "run_command", "ls")
        val waits = loadWaits(listOf("a", "b"), mapOf("a" to listOf(approval))) { id -> if (id == "a") throw IOException("offline") else listOf(fresh) }
        assertEquals(mapOf("a" to listOf(approval), "b" to listOf(fresh)), waits)
    }
}
