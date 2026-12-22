package groot.mobile

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.ToolCall
import groot.mobile.feature.chat.ChatActions
import groot.mobile.feature.chat.WorkSummary
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

private const val THOUGHT = "The user wants an evening departure."

@RunWith(AndroidJUnit4::class)
class ThoughtTest {
    @get:Rule
    val compose = createComposeRule()

    private fun show(calls: List<ToolCall>, streaming: Boolean = false) {
        val actions = ChatActions(
            botName = "Travel Planner",
            labels = sampleLabels,
            askOnlyTools = emptySet(),
            readOnly = false,
            now = { FIXED_NOW },
            onDecide = { _, _, _, _ -> },
            onAnswer = { _, _ -> },
            onOpenCredentials = {},
            onCancelCredentials = {},
            onOpenComputer = {},
            onOpenLink = {},
        )
        compose.setContent {
            GrootTheme {
                WorkSummary(calls, THOUGHT, streaming = streaming, startedAt = FIXED_NOW, createdAt = FIXED_NOW, actions = actions)
            }
        }
    }

    @Test
    fun `a thought without steps opens straight to its text`() {
        show(emptyList())
        compose.onNodeWithText("Thought").performClick()
        compose.onNodeWithText(THOUGHT).assertIsDisplayed()
        compose.onAllNodesWithText("Thought").assertCountEquals(1)
    }

    @Test
    fun `a live thought without steps opens straight to its text`() {
        compose.mainClock.autoAdvance = false
        show(emptyList(), streaming = true)
        compose.onNodeWithText("Thinking…", substring = true).performClick()
        compose.mainClock.advanceTimeBy(500)
        compose.onNodeWithText(THOUGHT).assertIsDisplayed()
        compose.onAllNodesWithText("Thinking…", substring = true).assertCountEquals(1)
    }

    @Test
    fun `a thought beside steps keeps its own row`() {
        show(listOf(tool("web_search"), tool("web_fetch")))
        compose.onAllNodesWithText("Thought").assertCountEquals(0)
        compose.onNodeWithText("(2 actions)", substring = true).performClick()
        compose.onNodeWithText("Thought").performClick()
        compose.onNodeWithText(THOUGHT).assertIsDisplayed()
    }
}
