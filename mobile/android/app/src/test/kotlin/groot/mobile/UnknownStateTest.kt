package groot.mobile

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.ChatMessage
import groot.mobile.data.api.ConnectionStatus
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.PushoverStatus
import groot.mobile.data.api.Routine
import groot.mobile.data.api.RoutineRunCard
import groot.mobile.data.api.TaskHome
import groot.mobile.data.api.TaskThread
import groot.mobile.data.tasks.originLine
import groot.mobile.feature.chat.ChatActions
import groot.mobile.feature.chat.MessageView
import groot.mobile.feature.chat.RoutineRunsLine
import groot.mobile.feature.chat.runsSummary
import groot.mobile.feature.manage.RoutineListActions
import groot.mobile.feature.manage.TaskDraft
import groot.mobile.feature.manage.TaskListActions
import groot.mobile.feature.manage.TasksScreen
import groot.mobile.feature.manage.TasksTab
import groot.mobile.feature.manage.statusLabel
import groot.mobile.feature.settings.pushoverFacts
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LocalContainer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class UnknownStateTest {
    @get:Rule
    val compose = createComposeRule()

    private fun showMessage(json: String) {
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
        val container = ApplicationProvider.getApplicationContext<GrootMobileApp>().container
        compose.setContent {
            GrootTheme {
                CompositionLocalProvider(LocalContainer provides container) {
                    MessageView(ChatMessage.from(JSONObject(json)), actions, onOpenImage = {}, onSaveFile = {}, onCopy = {})
                }
            }
        }
    }

    private fun showTasks(task: OwnerTask, thread: TaskThread, tab: TasksTab) {
        compose.setContent {
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(TaskHome(listOf(task), needsYou = if (task.ask != null) 1 else 0)),
                    tab = tab,
                    onTabChange = {},
                    draft = TaskDraft(),
                    botName = null,
                    waits = mapOf(task.id to thread.waits),
                    actions = TaskListActions(
                        onDraftChange = {}, onPickBot = {}, onHandOver = {}, onAddOwn = {}, onToggle = {}, onOpen = {}, onStart = {},
                        onDismissWithReason = {}, onDismiss = { _, _ -> }, onDecide = { _, _, _ -> }, onAnswer = { _, _, _ -> }, onRetry = {}, onBack = {},
                    ),
                    routines = Loadable.Ready<List<Routine>>(emptyList()),
                    routineActions = RoutineListActions(canCreate = false, onCreate = {}, onOpen = {}, onRetry = {}),
                )
            }
        }
    }

    private fun task(phase: String, origin: String = "you", ask: String = "null") =
        OwnerTask.from(
            JSONObject(
                """{"id":"t1","title":"Book flights","description":"To Tokyo","status":"in_progress","phase":"$phase","ask":$ask,"origin":"$origin",
                   "conversationId":"7","bot":{"id":"b1","name":"Travel"}}""",
            ),
        )

    private fun run(id: String, status: String, time: String) = RoutineRunCard.from(
        JSONObject("""{"id":"$id","routineId":"r","routineName":"Hourly check","status":"$status","trigger":"schedule","scheduledFor":"2026-11-06T${time}:00Z","finishedAt":"2026-11-06T${time}:00Z","output":null,"error":null}"""),
    )

    private val noWaits = TaskThread(emptyList(), emptyList(), busy = false)

    private companion object {
        const val APPROVAL = """{"kind":"approve","since":"2026-11-06T06:30:00.000Z","summary":"Approve: pay"}"""
    }

    @Test
    fun `a step in a state the app does not know is called unknown, folded and open`() {
        showMessage(
            """{"id":"m1","role":"assistant","text":"","status":"done","createdAt":$FIXED_NOW,"toolCalls":[
                {"id":"c1","name":"web_search","args":{},"status":"done"},{"id":"c2","name":"run_command","args":{},"status":"paused_by_budget"}]}""",
        )
        compose.onNodeWithText("(2 actions) · 1 unknown", substring = true).performClick()
        compose.onNodeWithText("Ran a command · unknown, update the app").assertIsDisplayed()
        compose.onNodeWithText("Searched the web").assertIsDisplayed()
    }

    @Test
    fun `a reply in a status the app does not know keeps its text and says so`() {
        showMessage("""{"id":"m1","role":"assistant","text":"Half an answer","status":"paused","createdAt":$FIXED_NOW}""")
        compose.onNodeWithText("Half an answer").assertIsDisplayed()
        compose.onNodeWithText("Unknown, update the app").assertIsDisplayed()
    }

    @Test
    fun `a message from a role the app does not know is not shown as the bot's`() {
        showMessage("""{"id":"m1","role":"moderator","text":"Held for review","status":"done","createdAt":$FIXED_NOW}""")
        compose.onNodeWithText("Unknown message, update the app").assertIsDisplayed()
        compose.onNodeWithText("Held for review").assertDoesNotExist()
    }

    @Test
    fun `a task in a phase the app does not know stays under Running and says so`() {
        showTasks(task("snoozed"), noWaits, TasksTab.Activity)
        compose.onNodeWithText("Running  1").assertIsDisplayed()
        compose.onNodeWithText("Book flights").assertIsDisplayed()
        compose.onNodeWithText("Unknown, update the app").assertIsDisplayed()
    }

    @Test
    fun `an ask of a kind the app does not know still waits in Needs you with its words and Later`() {
        showTasks(task("running", ask = """{"kind":"pay","since":"2026-11-06T06:30:00.000Z","summary":"Pay the deposit"}"""), noWaits, TasksTab.NeedsYou)
        compose.onNodeWithText("Needs you  1").assertIsDisplayed()
        compose.onNodeWithText("Pay the deposit").assertIsDisplayed()
        compose.onNodeWithContentDescription("Unknown, update the app").assertIsDisplayed()
        compose.onNodeWithText("Later").assertIsDisplayed()
    }

    @Test
    fun `a wait of a kind the app does not know is not shown as an empty question`() {
        showTasks(task("running", ask = APPROVAL), TaskThread.from(JSONObject("""{"messages":[],"waits":[{"kind":"payment","taskId":4}],"busy":false}""")), TasksTab.NeedsYou)
        compose.onNodeWithText("Something here waits for you. Update the app to answer it.").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithText("Send answers").fetchSemanticsNodes().size)
    }

    @Test
    fun `a folded group of routine runs says how many ended in a way the app does not know`() {
        compose.setContent {
            GrootTheme { RoutineRunsLine(listOf(run("r1", "failed", "06:31"), run("r2", "timed_out", "06:32"), run("r3", "timed_out", "06:33"))) }
        }
        compose.onNodeWithText("1 failed").assertIsDisplayed()
        compose.onNodeWithText("2 unknown").assertIsDisplayed()
        compose.onNodeWithContentDescription("Hourly check · ran 3× · last 12:03 · 1 failed · 2 unknown").assertIsDisplayed()
    }

    @Test
    fun `an origin, a run outcome, a connection and a Pushover state the app does not know are called unknown`() {
        assertEquals("Unknown origin, update the app", originLine(task("running", origin = "mail")))
        assertEquals("Hourly check · unknown, update the app · 12:00", runsSummary(listOf(run("r1", "deferred", "06:30"))).text)
        assertEquals("Unknown, update the app", statusLabel(ConnectionStatus.of("rate_limited")))
        assertEquals("Unknown, update the app", pushoverFacts(PushoverStatus.from(JSONObject("""{"channel":"pushover","state":"rate_limited","requiredEnv":[],"devices":[]}"""))))
    }
}
