package groot.mobile

import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.Notices
import groot.mobile.data.OwnerChoice
import groot.mobile.data.OwnerDecisions
import groot.mobile.data.api.ApiException
import groot.mobile.data.api.OwnerAnswer
import groot.mobile.data.api.OwnerQuestion
import groot.mobile.data.api.ToolStatus
import groot.mobile.data.chat.ToolLabels
import groot.mobile.feature.chat.ChatActions
import groot.mobile.feature.chat.OwnerQuestionsCard
import groot.mobile.feature.chat.WorkSummary
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OwnerDecisionsTest {
    @get:Rule
    val compose = createComposeRule()

    private val scope = CoroutineScope(Dispatchers.Unconfined)
    private val notices = Notices()
    private val said = mutableListOf<String>().also { said -> scope.launch { notices.messages.collect { said.add(it) } } }
    private val decisions = OwnerDecisions(scope, notices)

    private fun showApproval(server: suspend () -> Unit) {
        compose.setContent {
            val settling by decisions.settling.collectAsState()
            GrootTheme {
                WorkSummary(
                    listOf(tool("run_command", status = ToolStatus.AwaitingApproval, taskId = 7)),
                    null,
                    streaming = true,
                    startedAt = FIXED_NOW,
                    createdAt = FIXED_NOW,
                    actions = ChatActions(
                        botName = "Ops",
                        labels = ToolLabels(),
                        askOnlyTools = emptySet(),
                        readOnly = false,
                        now = { FIXED_NOW },
                        onDecide = { taskId, approved, _, _ ->
                            decisions.settle(taskId, if (approved) OwnerChoice.Approve else OwnerChoice.Deny, "Could not send your decision.") { server() }
                        },
                        onAnswer = { _, _ -> },
                        onOpenCredentials = {},
                        onCancelCredentials = {},
                        onOpenComputer = {},
                        onOpenLink = {},
                        settling = settling,
                    ),
                )
            }
        }
    }

    @Test
    fun `tapping Approve twice sends one decision, and the card stays locked after it lands`() {
        var sent = 0
        val reply = CompletableDeferred<Unit>()
        showApproval {
            sent++
            reply.await()
        }
        compose.onNodeWithText("Approve").performClick()
        compose.onNodeWithText("Approve").assertIsNotEnabled().performClick()
        compose.onNodeWithText("Deny").assertIsNotEnabled().performClick()
        reply.complete(Unit)
        compose.onNodeWithText("Approve").assertIsNotEnabled()
        assertEquals(1, sent)
        assertEquals(emptyList<String>(), said)
    }

    @Test
    fun `a decision that fails says why and unlocks the card`() {
        showApproval { throw ApiException(500, "internal", "The server is restarting.") }
        compose.onNodeWithText("Approve").performClick()
        compose.onNodeWithText("Approve").assertIsEnabled()
        assertEquals(listOf("The server is restarting."), said)
    }

    @Test
    fun `a request already answered elsewhere says so in plain words`() {
        showApproval { throw ApiException(409, "conflict", "Tool call 7 is not waiting for approval") }
        compose.onNodeWithText("Deny").performClick()
        assertEquals(listOf("That request is no longer waiting for you."), said)
    }

    @Test
    fun `a sign-in refused because the page moved keeps the server's reason`() {
        decisions.settle(9, OwnerChoice.SignIn, "Could not fill the sign-in.") { throw ApiException(409, "conflict", "The page moved. Ask again.") }
        assertEquals(listOf("The page moved. Ask again."), said)
        assertEquals(emptyMap<Int, OwnerChoice>(), decisions.settling.value)
    }

    @Test
    fun `typed answers survive leaving the screen, and Send answers locks`() {
        val restoration = StateRestorationTester(compose)
        var settling by mutableStateOf<OwnerChoice?>(null)
        var answers: List<OwnerAnswer>? = null
        restoration.setContent {
            GrootTheme {
                OwnerQuestionsCard("Ops", 3, listOf(OwnerQuestion("Which city?", null, emptyList(), false)), settling) {
                    answers = it
                    settling = OwnerChoice.Answer
                }
            }
        }
        compose.onNode(hasSetTextAction()).performTextInput("Chennai")
        restoration.emulateSavedInstanceStateRestore()
        compose.onNodeWithText("Send answers").performClick()
        assertEquals(listOf(OwnerAnswer(emptyList(), "Chennai")), answers)
        compose.onNodeWithText("Send answers").assertIsNotEnabled()
        compose.onNodeWithText("Dismiss").assertIsNotEnabled()
    }
}
