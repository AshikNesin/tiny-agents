package groot.mobile

import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.kit.theme.GrootTheme
import groot.mobile.data.AppLink
import groot.mobile.data.api.ApiClient
import groot.mobile.data.api.ApiSession
import groot.mobile.data.api.SessionUser
import groot.mobile.data.api.TaskThread
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onAllNodesWithText
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import groot.mobile.data.api.TinyAgentsApi
import groot.mobile.data.api.TaskMessage
import groot.mobile.data.api.MadeWatchHook
import groot.mobile.data.api.WatchHookStatus
import groot.mobile.data.parseAppLink
import groot.mobile.feature.chat.ChatContent
import groot.mobile.feature.home.AppDrawer
import groot.mobile.feature.home.BotMenuSheet
import groot.mobile.feature.manage.BotFilter
import groot.mobile.feature.manage.RoutineListActions
import groot.mobile.feature.manage.TaskDraft
import groot.mobile.feature.manage.TaskListActions
import groot.mobile.feature.manage.TaskPage
import groot.mobile.feature.manage.TaskPageActions
import groot.mobile.feature.manage.TaskScreen
import groot.mobile.feature.manage.TasksScreen
import groot.mobile.feature.manage.TasksTab
import groot.mobile.data.api.TaskHome
import groot.mobile.feature.manage.WatchHookSheet
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.LocalContainer
import groot.mobile.ui.components.markdownPlain
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
class WebParityTest {
    @get:Rule
    val compose = createComposeRule()

    private val server = "https://ta.example.com"

    private companion object {
        const val PHONE = "w412dp-h915dp-xxhdpi"
    }

    private val listActions = TaskListActions(
        onDraftChange = {}, onPickBot = {}, onHandOver = {}, onAddOwn = {}, onToggle = {}, onOpen = {}, onStart = {},
        onDismissWithReason = {}, onDismiss = { _, _ -> }, onDecide = { _, _, _ -> }, onAnswer = { _, _, _ -> }, onRetry = {}, onBack = {},
    )

    @Test
    fun `a watch's webhook sheet says a URL exists without showing or replacing it until asked`() {
        var makes = 0
        compose.setContent {
            GrootTheme {
                WatchHookSheet(
                    status = WatchHookStatus(exists = true, madeAt = null),
                    url = null,
                    making = false,
                    onMake = { makes++ },
                    onCopy = {},
                    onDismiss = {},
                )
            }
        }
        compose.onNodeWithText("This watch has a webhook URL.").assertIsDisplayed()
        compose.onNode(hasText("Making a new URL stops the old one.", substring = true)).assertIsDisplayed()
        assertEquals(0, makes)
        compose.onNodeWithText("Make a new URL").performClick()
        assertEquals(1, makes)
    }

    @Test
    fun `a watch with no webhook URL offers to make one`() {
        compose.setContent {
            GrootTheme {
                WatchHookSheet(WatchHookStatus(exists = false, madeAt = null), url = null, making = false, onMake = {}, onCopy = {}, onDismiss = {})
            }
        }
        compose.onNodeWithText("This watch has no webhook URL yet.").assertIsDisplayed()
        compose.onNodeWithText("Make a URL").assertIsDisplayed()
    }

    @Test
    fun `a just-made webhook URL says it is shown once and copies the URL`() {
        val copied = mutableListOf<String>()
        compose.setContent {
            GrootTheme {
                WatchHookSheet(
                    status = WatchHookStatus(exists = true, madeAt = 1_797_217_200_000),
                    url = "https://ta.example.com/api/v1/watches/hooks/abc123",
                    making = false,
                    onMake = {},
                    onCopy = { copied += it },
                    onDismiss = {},
                )
            }
        }
        compose.onNodeWithText("Copy it now: it is shown only once.").assertIsDisplayed()
        compose.onNodeWithText("Copy").performClick()
        assertEquals(listOf("https://ta.example.com/api/v1/watches/hooks/abc123"), copied)
        compose.onNodeWithText("Copied").assertIsDisplayed()
    }

    @Test
    fun `the webhook API reads whether a URL exists and makes one only on request`() = runBlocking {
        val calls = mutableListOf<String>()
        val http = OkHttpClient.Builder().addInterceptor(Interceptor { chain ->
            val request = chain.request()
            calls += "${request.method} ${request.url.encodedPath}"
            val body = if (request.method == "GET") """{"exists":true,"madeAt":"2026-12-14T03:00:00.000Z"}"""
            else """{"url":"https://ta.example.com/api/v1/watches/hooks/tok","madeAt":"2026-12-14T04:00:00.000Z"}"""
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                .body("""{"success":true,"data":$body}""".toResponseBody("application/json".toMediaType())).build()
        }).build()
        val session = object : ApiSession {
            override val serverUrl = "http://hook.test"
            override val token = "token"
            override fun onSessionInvalid() {}
        }
        val api = TinyAgentsApi(ApiClient(session, http))
        assertEquals(WatchHookStatus(exists = true, madeAt = 1_797_217_200_000), api.watchHook("t1"))
        assertEquals(listOf("GET /api/v1/tasks/t1/hook"), calls)
        assertEquals(MadeWatchHook("https://ta.example.com/api/v1/watches/hooks/tok", 1_797_220_800_000), api.makeWatchHook("t1"))
        assertEquals(listOf("GET /api/v1/tasks/t1/hook", "POST /api/v1/tasks/t1/hook"), calls)
    }

    @Test
    fun `a watch's own checks show as quiet lines, not as messages from you`() {
        val task = sampleTasks.first { it.botId != null }
        val hook = TaskMessage.from(JSONObject("""{"id":"m2","role":"user","text":"","failed":false,"tools":[],"watch":{"kind":"hook","body":"{\"price\":42}"}}"""))
        val look = TaskMessage.from(JSONObject("""{"id":"m1","role":"user","text":"","failed":false,"tools":[],"watch":{"kind":"look"}}"""))
        compose.setContent {
            GrootTheme {
                TaskScreen(
                    Loadable.Ready(TaskPage(task, TaskThread(listOf(look, hook), emptyList(), busy = false))),
                    TaskPageActions(onReply = { _, _ -> }, onDecide = { _, _ -> }, onAnswer = { _, _ -> }, onDone = {}, onMenu = {}, onOpenLink = {}, onRetry = {}, onBack = {}),
                )
            }
        }
        compose.onNodeWithText("Watch check").assertIsDisplayed()
        compose.onNodeWithText("Watch check · a webhook arrived").assertIsDisplayed()
        compose.onAllNodesWithText("You").assertCountEquals(0)
        compose.onNodeWithText("What it sent").performClick()
        compose.onNodeWithText("{\"price\":42}").assertIsDisplayed()
    }

    @Test
    @Config(qualifiers = "w360dp-h740dp-xxhdpi")
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun `on a narrow phone with large text a task's title is not squeezed by its header buttons`() {
        val task = sampleTasks.first { it.id == "t8" && it.botId != null }.copy(title = "Compare the three laptop quotes")
        compose.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale = 1.3f)) {
                GrootTheme {
                    TaskScreen(
                        Loadable.Ready(TaskPage(task, TaskThread(emptyList(), emptyList(), busy = false))),
                        TaskPageActions(onReply = { _, _ -> }, onDecide = { _, _ -> }, onAnswer = { _, _ -> }, onDone = {}, onMenu = {}, onOpenLink = {}, onRetry = {}, onBack = {}),
                    )
                }
            }
        }
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText("Compare the three laptop quotes").fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action!!(layouts)
        val title = layouts.single()
        assertFalse("the title is cut off", title.isLineEllipsized(title.lineCount - 1))
    }

    @Test
    @Config(qualifiers = PHONE)
    fun `Tasks shows one bot's work when that bot is picked`() {
        val tasks = TaskHome(sampleTasks + handedTask("t9", "Summarise the paper", phase = "running").copy(botId = "b2", botName = "Researcher"), needsYou = 1)
        compose.setContent {
            var only by remember { mutableStateOf<String?>(null) }
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(tasks),
                    tab = TasksTab.Activity,
                    onTabChange = {},
                    draft = TaskDraft(),
                    botName = null,
                    waits = emptyMap(),
                    actions = listActions,
                    routines = Loadable.Ready(sampleRoutines),
                    routineActions = RoutineListActions(canCreate = true, onCreate = {}, onOpen = {}, onRetry = {}),
                    filter = BotFilter(sampleBots, only, onPick = { only = it }),
                )
            }
        }
        compose.onNodeWithText("Get the March invoice").assertExists()
        compose.onNode(hasText("Researcher") and hasAnyAncestor(hasContentDescription("Show one bot"))).performClick()
        compose.onNodeWithText("Summarise the paper").assertIsDisplayed()
        compose.onNodeWithText("Get the March invoice").assertDoesNotExist()
        compose.onNodeWithText("All bots").performClick()
        compose.onNodeWithText("Book the flight to Lisbon").assertExists()
    }

    private fun showHome(home: TaskHome, tab: TasksTab, actions: TaskListActions = listActions, waits: Map<String, List<groot.mobile.data.api.TaskWait>> = emptyMap()) {
        compose.setContent {
            var shown by remember { mutableStateOf(tab) }
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(home),
                    tab = shown,
                    onTabChange = { shown = it },
                    draft = TaskDraft(),
                    botName = null,
                    waits = waits,
                    actions = actions,
                    routines = Loadable.Ready(sampleRoutines),
                    routineActions = RoutineListActions(canCreate = true, onCreate = {}, onOpen = {}, onRetry = {}),
                )
            }
        }
    }

    @Test
    @Config(qualifiers = PHONE)
    fun `Needs you counts what the server counts and answers an approval in place`() {
        val decided = mutableListOf<Pair<String, Boolean>>()
        showHome(
            sampleHome.copy(needsYou = 3),
            TasksTab.NeedsYou,
            listActions.copy(onDecide = { task, _, approved -> decided += task.id to approved }),
            waits = mapOf("t4" to listOf(groot.mobile.data.api.TaskWait.Approval(4, "pay_invoice", "{\"amount\":120}"))),
        )
        compose.onNodeWithText("Needs you  3").assertIsDisplayed()
        compose.onNodeWithText("Pay the hotel").assertIsDisplayed()
        compose.onNodeWithText("Approve: pay_invoice").assertIsDisplayed()
        compose.onNodeWithText("Approve").performClick()
        assertEquals(listOf("t4" to true), decided)
        compose.onNodeWithText("Compare three laptops").assertDoesNotExist()
    }

    @Test
    @Config(qualifiers = PHONE)
    fun `a due to-do is done or moved to tomorrow from its card, and every ask can wait till later`() {
        val due = task("d1", "Call the dentist").copy(ask = ask("due", "Due today"))
        val done = mutableListOf<String>()
        val tomorrow = mutableListOf<String>()
        val later = mutableListOf<String>()
        showHome(
            home(due),
            TasksTab.NeedsYou,
            listActions.copy(onToggle = { done += it.id }, onDueTomorrow = { tomorrow += it.id }, onLater = { later += it.key }),
        )
        compose.onNodeWithText("Due today").assertIsDisplayed()
        compose.onNodeWithText("Done").performClick()
        compose.onNodeWithText("Tomorrow").performClick()
        compose.onNodeWithText("Later").performClick()
        assertEquals(listOf(listOf("d1"), listOf("d1"), listOf("task:d1")), listOf(done, tomorrow, later))
    }

    @Test
    @Config(qualifiers = PHONE)
    fun `a snoozed ask folds under Later and comes back on a tap`() {
        val snoozed = handedTask("a1", "Reply to Priya", phase = "running", ask = ask("answer", "Which day?")).copy(snoozedUntil = FIXED_NOW + 3_600_000)
        val woken = mutableListOf<String>()
        showHome(home(snoozed, needsYou = 0), TasksTab.NeedsYou, listActions.copy(onWake = { woken += it.key }))
        compose.onNodeWithText("Nothing needs you").assertDoesNotExist()
        compose.onNodeWithText("Reply to Priya").assertDoesNotExist()
        compose.onNodeWithText("Later  1").performClick()
        compose.onNodeWithText("Reply to Priya").assertIsDisplayed()
        compose.onNodeWithText("Bring back").performClick()
        assertEquals(listOf("task:a1"), woken)
    }

    @Test
    @Config(qualifiers = PHONE)
    fun `Activity shows updates and running work, with ideas and done folded`() {
        showHome(sampleHome, TasksTab.NeedsYou)
        compose.onNodeWithText("Pay the hotel").assertIsDisplayed()
        compose.onNodeWithText("Activity").performClick()
        compose.onNodeWithText("Updates  1").assertIsDisplayed()
        compose.onNodeWithText("Compare three laptops").assertIsDisplayed()
        compose.onNodeWithText("Running  2").assertIsDisplayed()
        compose.onNodeWithText("Book the flight to Lisbon").assertIsDisplayed()
        compose.onNodeWithText("Draft the launch post").assertDoesNotExist()
        compose.onNodeWithText("Pay the electricity bill").assertDoesNotExist()
        compose.onNodeWithText("Pay the hotel").assertDoesNotExist()
        compose.onNodeWithText("Done  1").performClick()
        compose.onNodeWithText("Pay the electricity bill").assertIsDisplayed()
        compose.onNodeWithText("To-dos").performClick()
        compose.onNodeWithText("Book a table for Saturday dinner").assertIsDisplayed()
        compose.onNodeWithText("Compare three laptops").assertDoesNotExist()
    }

    @Test
    fun `the Scheduled tab follows the picked bot`() {
        compose.setContent {
            GrootTheme {
                TasksScreen(
                    state = Loadable.Ready(sampleHome),
                    tab = TasksTab.Scheduled,
                    onTabChange = {},
                    draft = TaskDraft(),
                    botName = null,
                    waits = emptyMap(),
                    actions = listActions,
                    routines = Loadable.Ready(sampleRoutines),
                    routineActions = RoutineListActions(canCreate = true, onCreate = {}, onOpen = {}, onRetry = {}),
                    filter = BotFilter(sampleBots, only = "b5"),
                )
            }
        }
        compose.onNodeWithText("Invoice reminders").assertIsDisplayed()
        compose.onNodeWithText("Morning summary").assertDoesNotExist()
    }

    @Test
    fun `a Tasks link keeps its tab and bot`() {
        assertEquals(AppLink.Screen("tasks?bot=b2"), parseAppLink("$server/tasks?bot=b2", server))
        assertEquals(AppLink.Screen("tasks?tab=activity&bot=b2"), parseAppLink("$server/tasks?tab=activity&bot=b2", server))
        assertEquals(AppLink.Screen("tasks?tab=activity&bot=b2"), parseAppLink("$server/tasks?tab=done&bot=b2", server))
        assertEquals(AppLink.Screen("tasks?tab=activity"), parseAppLink("$server/tasks?tab=progress", server))
        assertEquals(AppLink.Screen("tasks?tab=todos"), parseAppLink("$server/tasks?tab=todos", server))
        assertEquals(AppLink.Screen("tasks?tab=scheduled"), parseAppLink("$server/tasks?tab=scheduled", server))
        assertEquals(AppLink.Screen("tasks"), parseAppLink("$server/tasks?tab=inbox", server))
        assertEquals(
            listOf(TasksTab.NeedsYou, TasksTab.Activity, TasksTab.Activity, TasksTab.Todos, TasksTab.Scheduled),
            listOf(null, "activity", "done", "todos", "scheduled").map(TasksTab::of),
        )
    }

    @Test
    fun `the bot menu opens that bot's tasks`() {
        val opened = mutableListOf<String>()
        compose.setContent {
            GrootTheme {
                BotMenuSheet(bot = sampleBots[1], bots = sampleBotsState, onDismiss = {}, onNavigate = { opened += it }, onTogglePin = {})
            }
        }
        compose.onNodeWithText("Tasks").performClick()
        assertEquals(listOf("tasks?bot=b2"), opened)
    }

    @Test
    fun `the drawer keeps bot rows minimal as a single line`() {
        val bots = sampleBotsState.copy(bots = listOf(bot("b1", "Researcher", "**Weekly report:** three *new* papers, see `notes.md`")))
        compose.setContent {
            GrootTheme {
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
        compose.onNodeWithText("Researcher").assertIsDisplayed()
        compose.onNodeWithText("Weekly report: three new papers, see notes.md").assertDoesNotExist()
    }

    @Test
    fun `markdown flattens to one plain line`() {
        assertEquals("Done Picked two flights: Air India and Vistara", markdownPlain("## Done\n\n- Picked **two** flights: [Air India](https://x.in) and __Vistara__"))
        assertEquals("a b", markdownPlain("a\n\n---\n\nb"))
    }

    @Test
    fun `a chat that runs tools without asking says so in the dial's words and can ask again`() {
        var off = 0
        val container = ApplicationProvider.getApplicationContext<GrootMobileApp>().container
        compose.setContent {
            GrootTheme {
                CompositionLocalProvider(LocalContainer provides container) {
                ChatContent(
                    bot = sampleBots[0],
                    view = sampleChatView(busy = false).copy(yolo = true),
                    canAnswer = true,
                    guest = false,
                    actions = sampleActions(),
                    draft = "",
                    staged = emptyList(),
                    listState = rememberLazyListState(),
                    onDraftChange = {},
                    onAttach = {},
                    onRemoveStaged = {},
                    onSend = {},
                    onStop = {},
                    onWithdraw = {},
                    onLoadOlder = {},
                    onOpenImage = {},
                    onSaveFile = {},
                    onCopy = {},
                    onOpenLive = {},
                    onYoloOff = { off++ },
                )
                }
            }
        }
        compose.onNodeWithText("Tools in this chat run without asking you").assertIsDisplayed()
        compose.onNode(hasText("YOLO", substring = true)).assertDoesNotExist()
        compose.onNodeWithText("Ask first").performClick()
        assertEquals(1, off)
    }
}
