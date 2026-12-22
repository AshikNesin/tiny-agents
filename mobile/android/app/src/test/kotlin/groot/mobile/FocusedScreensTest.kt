package groot.mobile

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.NotificationEventDef
import groot.mobile.data.api.VaultOverview
import groot.mobile.data.vault.VaultPolicyDraft
import groot.mobile.feature.bots.BotEditor
import groot.mobile.feature.bots.BotEditorData
import groot.mobile.feature.manage.BotAccess
import groot.mobile.feature.manage.VaultPolicyForm
import groot.mobile.feature.manage.pageTitle
import groot.mobile.feature.manage.scheduleText
import groot.mobile.feature.manage.storageWorthShowing
import groot.mobile.feature.settings.eventGroups
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.time.ZoneId

@RunWith(AndroidJUnit4::class)
@Config(qualifiers = "w412dp-h915dp-xxhdpi")
class FocusedScreensTest {
    @get:Rule val compose = createComposeRule()

    private fun policy(start: VaultPolicyDraft, named: Boolean = true) {
        var value by mutableStateOf(start)
        compose.setContent {
            GrootTheme {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    VaultPolicyForm("login", value, { value = it }, listOf("browser_fill_secret"), sampleBots, named = named)
                }
            }
        }
    }

    @Test
    fun `a new bot shows what it needs and folds the rest`() {
        compose.setContent { GrootTheme { BotEditor(BotEditorData(null, emptyList(), emptyList(), emptyList()), sampleBotsState, onSave = {}, onDelete = {}) } }
        compose.onNodeWithText("Its own browser").assertDoesNotExist()
        compose.onNodeWithText("More options").performScrollTo().performClick()
        compose.onNodeWithText("Its own browser").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun `a folded vault policy still says who may use the item and where`() {
        policy(VaultPolicyDraft.defaultFor("login", "github").copy(origins = listOf("https://github.com"), bots = listOf(sampleBots[0].id), allowUnattended = true))
        compose.onNodeWithText("Ask every time").assertIsDisplayed()
        compose.onNodeWithText("Handle").assertDoesNotExist()
        compose.onNodeWithText("github · ${sampleBots[0].name} · github.com · in schedules").assertIsDisplayed()
    }

    @Test
    fun `a handle that blocks saving is never hidden`() {
        policy(VaultPolicyDraft.defaultFor("login", ""))
        compose.onNodeWithText("Handle").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun `an item without a name yet stays folded`() {
        policy(VaultPolicyDraft.defaultFor("login", ""), named = false)
        compose.onNodeWithText("Handle").assertDoesNotExist()
    }

    @Test
    fun `every bot hides the list unless one of them is left out`() {
        var chosen by mutableStateOf(sampleBots.map { it.id })
        compose.setContent { GrootTheme { Column { BotAccess(true, sampleBots, chosen, onAllBots = {}, onToggle = {}) } } }
        compose.onNodeWithText(sampleBots[0].name).assertDoesNotExist()
        chosen = chosen.drop(1)
        compose.onNodeWithText(sampleBots[0].name).assertIsDisplayed()
    }

    @Test
    fun `notification groups start with what needs you`() {
        fun def(event: String, category: String) = NotificationEventDef.from(JSONObject(mapOf("event" to event, "category" to category, "label" to event)))
        val groups = eventGroups(listOf(def("boot", "system"), def("approval", "needs_input"), def("brief", "notify"), def("question", "needs_input")))
        assertEquals(listOf("needs_input", "notify", "system"), groups.map { it.first })
        assertEquals(listOf("approval", "question"), groups.first().second.map { it.event })
    }

    @Test
    fun `a schedule names its time zone only when it is not the phone's`() {
        val text = "At 09:00, Monday through Friday (Asia/Kolkata)"
        assertEquals("At 09:00, Monday through Friday", scheduleText(text, ZoneId.of("Asia/Kolkata")))
        assertEquals(text, scheduleText(text, ZoneId.of("Europe/London")))
    }

    @Test
    fun `memory pages read as titles, not file names`() {
        assertEquals("About you", pageTitle("USER.md"))
        assertEquals("Notes", pageTitle("MEMORY.md"))
        assertEquals("Flight plans", pageTitle("topics/flight-plans.md"))
    }

    @Test
    fun `storage shows only when there is something to do or choose`() {
        fun overview(json: String) = VaultOverview.from(JSONObject(json))
        assertEquals(false, storageWorthShowing(overview("""{"backends":[{"name":"local","configured":true,"read":{"state":"ready"},"write":{"state":"ready"}}]}""")))
        assertEquals(true, storageWorthShowing(overview("""{"backends":[{"name":"local","configured":true,"read":{"state":"error","detail":"Locked"},"write":{"state":"ready"}}]}""")))
        assertEquals(true, storageWorthShowing(overview("""{"backends":[{"name":"local","configured":true,"read":{"state":"ready"},"write":{"state":"ready"}}],"movableToOnePassword":2}""")))
    }
}
