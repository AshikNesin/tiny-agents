package groot.mobile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.NotificationPrefs
import groot.mobile.data.chat.ToolLabels
import groot.mobile.feature.chat.OwnerApprovalCard
import groot.mobile.ui.components.DateField
import groot.mobile.ui.components.PrimaryButton
import groot.mobile.ui.components.TimeField
import groot.mobile.ui.components.plural
import groot.mobile.ui.components.upcoming
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w412dp-h915dp-xxhdpi")
class UiPolishTest {
    @get:Rule
    val compose = createComposeRule()

    private fun card(tool: String, preview: String) = compose.setContent {
        GrootTheme { OwnerApprovalCard("Travel", ToolLabels(ask = mapOf("pay_invoice" to "pay an invoice")), tool, preview, null) {} }
    }

    @Test
    fun `a task's approval says what the bot wants in words and lists every value it sends`() {
        card("pay_invoice", """{"amount":120,"pay_to":"Hotel Lisboa","options":{"tip":false}}""")
        compose.onNodeWithText("Travel wants to pay an invoice").assertExists()
        compose.onNodeWithText("Amount").assertExists()
        compose.onNodeWithText("120").assertExists()
        compose.onNodeWithText("Pay to").assertExists()
        compose.onNodeWithText("Hotel Lisboa").assertExists()
        compose.onNodeWithText("""{"tip":false}""").assertExists()
    }

    @Test
    fun `a preview the server cut short is shown as it came, never hidden`() {
        card("pay_invoice", """{"amount":120,"note":"thanks for…""")
        compose.onNodeWithText("""{"amount":120,"note":"thanks for…""").assertExists()
    }

    @Test
    fun `the next run reads like a day and a time`() {
        val zone = ZoneId.of("Asia/Kolkata")
        fun at(text: String) = Instant.parse(text).toEpochMilli()
        val now = at("2026-12-22T17:30:00Z")
        assertEquals("today 23:45", upcoming(at("2026-12-22T18:15:00Z"), now, zone))
        assertEquals("tomorrow 09:00", upcoming(at("2026-12-23T03:30:00Z"), now, zone))
        assertEquals("1 Jan, 09:00", upcoming(at("2027-01-01T03:30:00Z"), now, zone))
    }

    @Test
    fun `one is not plural`() {
        assertEquals("0 bots", plural(0, "bot"))
        assertEquals("1 bot", plural(1, "bot"))
        assertEquals("2 bots", plural(2, "bot"))
    }

    @Test
    fun `a time is picked, not typed`() {
        var time by mutableStateOf("22:15")
        compose.setContent { GrootTheme { TimeField("From", time, { time = it }) } }
        compose.onNodeWithText("22:15").performClick()
        compose.onNodeWithContentDescription("6 hours").performClick()
        compose.onNodeWithText("Set").performClick()
        assertEquals("06:15", time)
        compose.onNodeWithText("06:15").assertExists()
        compose.onNodeWithText("Set").assertDoesNotExist()
    }

    @Test
    fun `cancelling the date picker keeps the date`() {
        var date by mutableStateOf("2099-03-04")
        compose.setContent { GrootTheme { DateField("Date", date, { date = it }) } }
        compose.onNodeWithText("Wed 4 Mar 2099").performClick()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals("2099-03-04", date)
        compose.onNodeWithText("Wed 4 Mar 2099").performClick()
        compose.onNodeWithText("Set").performClick()
        assertEquals("2099-03-04", date)
    }

    @Test
    fun `a button keeps its width while it works`() {
        var loading by mutableStateOf(false)
        compose.setContent { GrootTheme { PrimaryButton("Approve", onClick = {}, loading = loading, modifier = Modifier.testTag("button")) } }
        val before = compose.onNodeWithTag("button").getBoundsInRoot()
        loading = true
        compose.waitForIdle()
        assertEquals(before, compose.onNodeWithTag("button").getBoundsInRoot())
    }

    @Test
    fun `saved notification settings match what the server sends back, whatever else it adds`() {
        val mine = NotificationPrefs.from(JSONObject("""{"deliverTo":"webpush","reminderMinutes":30}"""))
        val servers = NotificationPrefs.from(JSONObject("""{"deliverTo":"webpush","reminderMinutes":30,"new":1}"""))
        assertEquals(true, mine.sameAs(servers))
        assertEquals(false, mine.copy(reminderMinutes = 5).sameAs(servers))
    }
}
