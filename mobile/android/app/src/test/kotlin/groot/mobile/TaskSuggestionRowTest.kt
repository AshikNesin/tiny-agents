package groot.mobile

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.Routine
import groot.mobile.data.api.TaskHome
import groot.mobile.feature.manage.RoutineListActions
import groot.mobile.feature.manage.TaskDraft
import groot.mobile.feature.manage.TaskListActions
import groot.mobile.feature.manage.TasksScreen
import groot.mobile.feature.manage.TasksTab
import groot.mobile.ui.components.Loadable
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TaskSuggestionRowTest {
    @get:Rule
    val compose = createComposeRule()

    private val suggestion = handedTask(
        "s1",
        "Fetch refund amount for Chennai-Madurai ticket",
        phase = "todo",
        origin = "suggestion",
        description = "The owner asked how much refund they'd get.",
    ).copy(status = "todo", conversationId = null)

    private fun show(started: MutableList<String>, dismissed: MutableList<Pair<String, String?>>, reasons: MutableList<String>) {
        compose.setContent {
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(TaskHome(listOf(suggestion))),
                    tab = TasksTab.Activity,
                    onTabChange = {},
                    draft = TaskDraft(),
                    botName = null,
                    waits = emptyMap(),
                    actions = TaskListActions(
                        onDraftChange = {}, onPickBot = {}, onHandOver = {}, onAddOwn = {}, onToggle = {}, onOpen = {},
                        onStart = { started += it.id },
                        onDismissWithReason = { reasons += it.id },
                        onDismiss = { task, reason -> dismissed += task.id to reason },
                        onDecide = { _, _, _ -> }, onAnswer = { _, _, _ -> }, onRetry = {}, onBack = {},
                    ),
                    routines = Loadable.Ready<List<Routine>>(emptyList()),
                    routineActions = RoutineListActions(canCreate = false, onCreate = {}, onOpen = {}, onRetry = {}),
                )
            }
        }
        compose.onNodeWithText("Start").assertDoesNotExist()
        compose.onNodeWithText("Ideas from your bots  1").performClick()
    }

    @Test
    fun `a suggestion's buttons start under its title, not under the dot`() {
        show(mutableListOf(), mutableListOf(), mutableListOf())

        val title = compose.onNodeWithText(suggestion.title, useUnmergedTree = true).getUnclippedBoundsInRoot()
        val start = compose.onNodeWithText("Start").getUnclippedBoundsInRoot()

        assertEquals(title.left.value, start.left.value, 0.5f)
    }

    @Test
    fun `Start, Dismiss and the reason menu each act on the suggestion in one tap`() {
        val started = mutableListOf<String>()
        val dismissed = mutableListOf<Pair<String, String?>>()
        val reasons = mutableListOf<String>()
        show(started, dismissed, reasons)

        compose.onNodeWithText("Start").performClick()
        compose.onNodeWithText("Dismiss").performClick()
        compose.onNodeWithContentDescription("Dismiss with a reason").performClick()

        assertEquals(listOf("s1"), started)
        assertEquals(listOf("s1" to null), dismissed)
        assertEquals(listOf("s1"), reasons)
        compose.onNodeWithText("Why…").assertDoesNotExist()
    }
}
