package groot.mobile

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.chat.ToolLabels
import groot.mobile.feature.chat.OwnerApprovalCard
import groot.mobile.ui.components.plural
import groot.mobile.ui.components.upcoming
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId

@RunWith(AndroidJUnit4::class)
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
}
