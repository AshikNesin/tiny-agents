package groot.mobile

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.api.Routine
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
class TasksScheduledTest {
    @get:Rule
    val compose = createComposeRule()

    private val actions = TaskListActions(
        onDraftChange = {},
        onPickBot = {},
        onHandOver = {},
        onAddOwn = {},
        onToggle = {},
        onOpen = {},
        onStart = {},
        onDismissWithReason = {},
        onDismiss = { _, _ -> },
        onDecide = { _, _, _ -> },
        onAnswer = { _, _, _ -> },
        onRetry = {},
        onBack = {},
    )

    @Test
    fun `the Scheduled tab lists the routines and opens the one tapped`() {
        val opened = mutableListOf<String>()
        var created = 0
        compose.setContent {
            var tab by remember { mutableStateOf(TasksTab.NeedsYou) }
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(sampleHome),
                    tab = tab,
                    onTabChange = { tab = it },
                    draft = TaskDraft(),
                    botName = null,
                    waits = emptyMap(),
                    actions = actions,
                    routines = Loadable.Ready<List<Routine>>(sampleRoutines),
                    routineActions = RoutineListActions(canCreate = true, onCreate = { created++ }, onOpen = { opened += it.id }, onRetry = {}),
                )
            }
        }
        compose.onNodeWithText("Morning summary").assertDoesNotExist()
        compose.onNodeWithText("Scheduled").performClick()
        compose.onNodeWithText("Morning summary").assertIsDisplayed()
        compose.onNodeWithText("Invoice reminders").performClick()
        compose.onNodeWithContentDescription("New schedule").performClick()
        assertEquals(listOf("r2"), opened)
        assertEquals(1, created)
    }

    @Test
    fun `with nothing scheduled the tab says so and offers a new routine`() {
        compose.setContent {
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(sampleHome),
                    tab = TasksTab.Scheduled,
                    onTabChange = {},
                    draft = TaskDraft(),
                    botName = null,
                    waits = emptyMap(),
                    actions = actions,
                    routines = Loadable.Ready(emptyList()),
                    routineActions = RoutineListActions(canCreate = true, onCreate = {}, onOpen = {}, onRetry = {}),
                )
            }
        }
        compose.onNodeWithText("Nothing scheduled").assertIsDisplayed()
        compose.onNodeWithText("What do you want done?").assertDoesNotExist()
    }
}
