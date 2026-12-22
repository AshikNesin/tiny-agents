package groot.mobile

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.ToolStatus
import groot.mobile.feature.chat.ChatActions
import groot.mobile.feature.chat.WorkSummary
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AllowEveryBotTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `allow for every bot sends the waiting tool for every bot`() {
        var allowed: Pair<Int, String>? = null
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
            onAllowEveryBot = { taskId, name -> allowed = taskId to name },
        )
        compose.setContent {
            GrootTheme {
                WorkSummary(listOf(tool("run_command", status = ToolStatus.AwaitingApproval, taskId = 7)), null, streaming = true, startedAt = FIXED_NOW, createdAt = FIXED_NOW, actions = actions)
            }
        }
        compose.onNodeWithText("Allow for every bot").performClick()
        assertEquals(7 to "run_command", allowed)
    }

    @Test
    fun `Always allow names the tool a wrapped call would run, which is the one the server checks`() {
        val allowed = mutableListOf<String?>()
        val actions = ChatActions(
            botName = "Ops",
            labels = sampleLabels,
            askOnlyTools = setOf("send_money"),
            readOnly = false,
            now = { FIXED_NOW },
            onDecide = { _, _, name, _ -> allowed.add(name) },
            onAnswer = { _, _ -> },
            onOpenCredentials = {},
            onCancelCredentials = {},
            onOpenComputer = {},
            onOpenLink = {},
        )
        val wrapped = tool("call_tool", mapOf("name" to "run_command", "arguments" to mapOf("command" to "pnpm test")), ToolStatus.AwaitingApproval, taskId = 7)
        compose.setContent {
            GrootTheme { WorkSummary(listOf(wrapped), null, streaming = true, startedAt = FIXED_NOW, createdAt = FIXED_NOW, actions = actions) }
        }
        compose.onNodeWithText("Ops wants to run a command").assertExists()
        compose.onNodeWithText("Always allow").performClick()
        assertEquals(listOf<String?>("run_command"), allowed)
    }

    @Test
    fun `Always allow names the tool a codemode script waits on, which is the one the server checks`() {
        val allowed = mutableListOf<String?>()
        val actions = ChatActions(
            botName = "Ops",
            labels = sampleLabels,
            askOnlyTools = setOf("send_money"),
            readOnly = false,
            now = { FIXED_NOW },
            onDecide = { _, _, name, _ -> allowed.add(name) },
            onAnswer = { _, _ -> },
            onOpenCredentials = {},
            onCancelCredentials = {},
            onOpenComputer = {},
            onOpenLink = {},
        )
        val script = tool("codemode", mapOf("code" to "return await tools.run_command({ command: 'pnpm test' })"), ToolStatus.AwaitingApproval, taskId = 7)
            .copy(gated = "run_command")
        compose.setContent {
            GrootTheme { WorkSummary(listOf(script), null, streaming = true, startedAt = FIXED_NOW, createdAt = FIXED_NOW, actions = actions) }
        }
        compose.onNodeWithText("Always allow").performClick()
        assertEquals(listOf<String?>("run_command"), allowed)
    }

    @Test
    fun `a wrapped tool that must always ask offers no Always allow`() {
        val actions = ChatActions(
            botName = "Ops",
            labels = sampleLabels,
            askOnlyTools = setOf("send_money"),
            readOnly = false,
            now = { FIXED_NOW },
            onDecide = { _, _, _, _ -> },
            onAnswer = { _, _ -> },
            onOpenCredentials = {},
            onCancelCredentials = {},
            onOpenComputer = {},
            onOpenLink = {},
        )
        val wrapped = tool("call_tool", mapOf("name" to "send_money"), ToolStatus.AwaitingApproval, taskId = 7)
        compose.setContent {
            GrootTheme { WorkSummary(listOf(wrapped), null, streaming = true, startedAt = FIXED_NOW, createdAt = FIXED_NOW, actions = actions) }
        }
        compose.onNodeWithText("Approve").assertExists()
        compose.onNodeWithText("Always allow").assertDoesNotExist()
    }
}
