package groot.mobile

import androidx.compose.runtime.getValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.CodeHandoff
import groot.mobile.data.api.HandoffPullRequest
import groot.mobile.data.api.HandoffThread
import groot.mobile.data.api.RoutineRun
import groot.mobile.data.api.SessionUser
import groot.mobile.data.api.TaskMessage
import groot.mobile.data.api.TaskThread
import groot.mobile.feature.home.AppDrawer
import groot.mobile.feature.home.HomeTopBar
import groot.mobile.feature.manage.RoutineSheet
import groot.mobile.feature.manage.RoutineSheetActions
import groot.mobile.feature.manage.TaskEditSheet
import groot.mobile.feature.manage.TaskMenuSheet
import groot.mobile.feature.manage.TaskPage
import groot.mobile.feature.manage.TaskPageActions
import groot.mobile.feature.manage.TaskScreen
import groot.mobile.feature.manage.RoutineListActions
import groot.mobile.feature.manage.TaskDraft
import groot.mobile.feature.manage.TaskListActions
import groot.mobile.feature.manage.TasksScreen
import groot.mobile.feature.manage.TasksTab
import groot.mobile.data.api.TaskHome
import groot.mobile.ui.components.Loadable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

@RunWith(AndroidJUnit4::class)
class TaskFrictionsTest {
    @get:Rule
    val compose = createComposeRule()

    private val handed = sampleTasks.first { it.id == "t4" && it.botId != null }

    @Test
    fun `the drawer's Tasks tile and the menu button say how many tasks need the owner`() {
        val bots = sampleBotsState.copy(bots = sampleBots.take(1), tasksNeedingYou = 7)
        compose.setContent {
            GrootTheme {
                HomeTopBar(bot = null, bots = bots, onMenu = {}, onTitle = {})
                AppDrawer(
                    bots = bots,
                    selectedBotId = null,
                    user = SessionUser(1, "ashik@example.com", "Ashik"),
                    onSelectBot = {},
                    onNewBot = {},
                    onNavigate = {},
                    onRetry = {},
                    now = { FIXED_NOW },
                )
            }
        }
        compose.onNode(hasContentDescription("Open the menu, 7 tasks need you")).assertExists()
        compose.onNodeWithText("Tasks").assertExists()
        compose.onNodeWithText("7").assertExists()
    }

    @Test
    fun `deleting a task from its menu asks first`() {
        var deleted = 0
        compose.setContent {
            GrootTheme {
                TaskMenuSheet(
                    task = handed,
                    canMove = false,
                    isWatch = false,
                    onMove = {},
                    onHook = {},
                    onDelete = { deleted++ },
                    onDismiss = {},
                )
            }
        }
        compose.onNodeWithText("Delete task").performClick()
        assertEquals(0, deleted)
        compose.onNodeWithText("The task and its thread are deleted. Work it handed to T3 Code is kept.").assertIsDisplayed()
        compose.onNodeWithText("Delete").performClick()
        assertEquals(1, deleted)
    }

    @Test
    fun `deleting a to-do asks first, and Cancel keeps it`() {
        var deleted = 0
        compose.setContent {
            GrootTheme {
                TaskEditSheet(task = sampleTasks.first { it.id == "t3" }, onSave = { _, _, _ -> }, onDelete = { deleted++ }, onDismiss = {})
            }
        }
        compose.onNodeWithText("Delete").performClick()
        compose.onNodeWithText("The task is permanently deleted.").assertIsDisplayed()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals(0, deleted)
        compose.onNodeWithText("Delete").performClick()
        compose.onNodeWithText("Delete").performClick()
        assertEquals(1, deleted)
    }

    @Test
    fun `a routine's sheet reads its runs again each time it opens`() {
        var reads = 0
        val run = RoutineRun("run1", "r1", FIXED_NOW, "delivered", "manual", FIXED_NOW, "Echo: summary", null, null, null)
        compose.setContent {
            var open by remember { mutableStateOf(true) }
            GrootTheme {
                if (open) {
                    RoutineSheet(
                        routine = sampleRoutines[0],
                        loadRuns = { if (reads++ == 0) emptyList() else listOf(run) },
                        actions = RoutineSheetActions(
                            onDismiss = {},
                            onEdit = { open = false },
                            onRun = {},
                            onPause = {},
                            onResume = {},
                            onDelete = {},
                        ),
                    )
                } else {
                    TextButton(onClick = { open = true }) { Text("Open again") }
                }
            }
        }
        compose.onNodeWithText("It has not run yet.").assertIsDisplayed()
        compose.onNodeWithText("Edit").performClick()
        compose.onNodeWithText("Open again").performClick()
        compose.onNodeWithText("Echo: summary").assertIsDisplayed()
        assertEquals(2, reads)
    }

    @Test
    fun `deleting a routine asks first`() {
        var deleted = 0
        compose.setContent {
            GrootTheme {
                RoutineSheet(
                    routine = sampleRoutines[0],
                    loadRuns = { emptyList() },
                    actions = RoutineSheetActions(onDismiss = {}, onEdit = {}, onRun = {}, onPause = {}, onResume = {}, onDelete = { deleted++ }),
                )
            }
        }
        compose.onNodeWithText("Delete").performClick()
        assertEquals(0, deleted)
        compose.onNodeWithText("The schedule and its run history are permanently deleted.").assertIsDisplayed()
        compose.onNodeWithText("Delete").performClick()
        assertEquals(1, deleted)
    }

    @Test
    fun `a reply that only used tools shows its tools without an empty bubble`() {
        compose.setContent {
            GrootTheme {
                TaskScreen(
                    Loadable.Ready(
                        TaskPage(
                            handed,
                            TaskThread(
                                messages = listOf(TaskMessage("m1", fromOwner = false, text = "", failed = false, tools = listOf("ask_owner"))),
                                waits = emptyList(),
                                busy = false,
                            ),
                        ),
                    ),
                    TaskPageActions(onReply = { _, _ -> }, onDecide = { _, _ -> }, onAnswer = { _, _ -> }, onDone = {}, onMenu = {}, onOpenLink = {}, onRetry = {}, onBack = {}),
                )
            }
        }
        compose.onNodeWithText("Used ask owner").assertIsDisplayed()
        compose.onNode(SemanticsMatcher("shows blank text") { node -> node.config.getOrNull(SemanticsProperties.Text).orEmpty().any { it.text.isBlank() } }).assertDoesNotExist()
    }

    @Test
    fun `a task shows what it handed to T3 Code, and its pull request opens in the browser`() {
        val handoff = CodeHandoff(
            id = "h1",
            title = "Rework billing",
            repo = "acme/web",
            status = "needs_user",
            summary = "The invoice page is split in two.",
            question = "Keep the old export?",
            threads = listOf(HandoffThread("t3://thread/42", "42")),
            pullRequests = listOf(HandoffPullRequest("https://github.com/acme/web/pull/7", "open")),
            botId = "b1",
            botName = "Travel",
            conversationId = null,
            inTask = true,
            createdAt = FIXED_NOW,
            updatedAt = FIXED_NOW,
        )
        val opened = mutableListOf<String>()
        compose.setContent {
            GrootTheme {
                TaskScreen(
                    Loadable.Ready(TaskPage(handed.copy(code = listOf(handoff)), TaskThread(emptyList(), emptyList(), busy = false))),
                    TaskPageActions(
                        onReply = { _, _ -> }, onDecide = { _, _ -> }, onAnswer = { _, _ -> }, onDone = {}, onMenu = {},
                        onOpenLink = { opened.add(it) }, onRetry = {}, onBack = {},
                    ),
                )
            }
        }
        compose.onNodeWithText("Rework billing").assertIsDisplayed()
        compose.onNodeWithText("Needs you · acme/web").assertIsDisplayed()
        compose.onNodeWithText("Keep the old export?").assertIsDisplayed()
        compose.onNodeWithText("The invoice page is split in two.").assertIsDisplayed()
        compose.onNodeWithText("t3://thread/42").assertIsDisplayed()
        compose.onNodeWithText("https://github.com/acme/web/pull/7").performClick()
        assertEquals(listOf("https://github.com/acme/web/pull/7"), opened)
    }

    @Test
    @Config(qualifiers = "w360dp-h740dp-xxhdpi")
    fun `with large text the hand-over buttons wrap instead of cutting a label off`() {
        compose.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 1.5f)) {
                GrootTheme {
                    TasksScreen(
                        state = Loadable.Ready(TaskHome(emptyList())),
                        tab = TasksTab.NeedsYou,
                        onTabChange = {},
                        draft = TaskDraft(text = "Call the bank"),
                        botName = null,
                        waits = emptyMap(),
                        actions = TaskListActions(
                            onDraftChange = {}, onPickBot = {}, onHandOver = {}, onAddOwn = {}, onToggle = {}, onOpen = {}, onStart = {},
                            onDismissWithReason = {}, onDismiss = { _, _ -> }, onDecide = { _, _, _ -> }, onAnswer = { _, _, _ -> }, onRetry = {}, onBack = {},
                        ),
                        routines = Loadable.Loading,
                        routineActions = RoutineListActions(canCreate = true, onCreate = {}, onOpen = {}, onRetry = {}),
                    )
                }
            }
        }
        for (label in listOf("Auto", "Watch", "To-do")) {
            val layouts = mutableListOf<TextLayoutResult>()
            compose.onNodeWithText(label).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action!!(layouts)
            assertFalse("$label is cut off", layouts.single().hasVisualOverflow)
        }
    }
}
