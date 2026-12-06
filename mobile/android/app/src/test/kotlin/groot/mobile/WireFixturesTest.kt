package groot.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import groot.mobile.data.api.Bot
import groot.mobile.data.api.BotListEntry
import groot.mobile.data.api.BotStreamEvent
import groot.mobile.data.api.Capability
import groot.mobile.data.api.ChatPage
import groot.mobile.data.api.CodeHarness
import groot.mobile.data.api.CodeModel
import groot.mobile.data.api.CodeProject
import groot.mobile.data.api.CodeThreadEvent
import groot.mobile.data.api.CodeThreadSnapshot
import groot.mobile.data.api.CodeThreadSummary
import groot.mobile.data.api.Guest
import groot.mobile.data.api.Memory
import groot.mobile.data.api.MessageRole
import groot.mobile.data.api.ModelsResponse
import groot.mobile.data.api.NotificationSettingsView
import groot.mobile.data.api.OwnerTask
import groot.mobile.data.api.PastChat
import groot.mobile.data.api.PastChatView
import groot.mobile.data.api.Routine
import groot.mobile.data.api.RoutineRun
import groot.mobile.data.api.Schedule
import groot.mobile.data.api.SessionUser
import groot.mobile.data.api.Skill
import groot.mobile.data.api.TranscriptItem
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class WireFixturesTest {
    private val now = 1793946600000L

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }

    private fun text(name: String): String {
        assertTrue("$name is missing from FIXTURES", name in FIXTURES)
        val stream = WireFixturesTest::class.java.getResourceAsStream("/wire/$name.json")
            ?: error("No fixture wire/$name.json: run pnpm mobile:fixtures in the tiny-agents root")
        return stream.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private fun obj(name: String) = JSONObject(text(name))

    private fun arr(name: String) = JSONArray(text(name))

    @Test
    fun `the signed-in user parses`() {
        val user = SessionUser.from(obj("get-auth-me"))
        assertEquals(1, user.id)
        assertEquals("android-wire@example.com", user.email)
    }

    @Test
    fun `the bots list parses`() {
        val bots = arr("get-bots").objects().map(BotListEntry::from)
        assertEquals(listOf("Echo", "Pinned"), bots.map { it.name })
        val echo = bots[0]
        assertTrue(echo.id.isNotEmpty() && echo.conversationId.isNotEmpty())
        assertEquals("Echo: hello", echo.lastMessagePreview)
        assertEquals("test-model", echo.modelId)
        assertEquals(now, echo.lastActivityAt)
        assertFalse(echo.replying)
        assertEquals(now, bots[1].pinnedAt)
    }

    @Test
    fun `a bot parses`() {
        val bot = Bot.from(obj("get-bots-id"))
        assertEquals("Echo", bot.name)
        assertEquals("Be brief.", bot.systemPrompt)
        assertEquals("shared", bot.browserProfile)
        assertEquals(1, bot.skillIds.size)
        assertTrue(bot.memoryEnabled)
    }

    @Test
    fun `the chat stream snapshot and history pages parse`() {
        val snapshot = BotStreamEvent.from(obj("get-bots-id-stream")) as BotStreamEvent.Snapshot
        assertEquals(listOf(MessageRole.User, MessageRole.Assistant), snapshot.state.messages.map { it.role })
        assertEquals(listOf("hello", "Echo: hello"), snapshot.state.messages.map { it.text })
        assertEquals("wire-turn-0002", snapshot.state.messages[0].requestId)
        assertEquals("test-model", snapshot.state.messages[1].model)
        assertEquals(now, snapshot.state.messages[1].createdAt)
        assertFalse(snapshot.state.busy)

        val page = ChatPage.from(obj("get-bots-id-messages"))
        assertEquals(listOf("hello"), page.messages.map { it.text })
        assertEquals(snapshot.state.messages[0].id, page.messages[0].id)
        assertFalse(page.hasMore)
    }

    @Test
    fun `past chats parse`() {
        val chats = obj("get-bots-id-chats").getJSONArray("chats").objects().map(PastChat::from)
        assertEquals(listOf("first"), chats.map { it.title })
        assertEquals(2, chats[0].messageCount)
        assertEquals(now, chats[0].endedAt)

        val view = PastChatView.from(obj("get-bots-id-chats-chatid"))
        assertEquals(chats[0].id, view.chat.id)
        assertEquals(listOf("first", "Echo: first"), view.state.messages.map { it.text })
    }

    @Test
    fun `memories parse`() {
        val memories = obj("get-bots-id-memories").getJSONArray("memories").objects().map(Memory::from)
        assertEquals(listOf("Prefers window seats"), memories.map { it.text })
        assertEquals("preference", memories[0].category)
        assertEquals(now, memories[0].createdAt)
        assertTrue(memories[0].botId.isNotEmpty())
    }

    @Test
    fun `models and capabilities parse`() {
        val models = ModelsResponse.from(obj("get-models"))
        assertEquals(listOf("test-model", "test-model-2"), models.models.map { it.id })
        assertEquals("Faux", models.models[0].providerName)
        assertTrue(models.models[0].reasoning)
        assertEquals("test-model", models.defaultModelId)
        assertEquals(2, models.providers.single().modelCount)

        val capabilities = obj("get-capabilities").getJSONArray("capabilities").objects().map(Capability::from)
        val questions = capabilities.first { it.id == "questions" }
        assertEquals("toolkit", questions.kind)
        assertTrue(questions.tools.first { it.name == "ask_owner" }.readOnly)
        assertTrue(capabilities.first { it.id == "tool-search" }.auto)
    }

    @Test
    fun `routines and their runs parse`() {
        val routine = arr("get-routines").objects().map(Routine::from).single()
        assertEquals("Hourly check", routine.name)
        assertEquals("Echo", routine.botName)
        assertEquals(Schedule.Interval(60), routine.schedule)
        assertEquals("Every hour", routine.scheduleDescription)
        assertEquals("scheduled", routine.state)
        assertEquals(now + 3_600_000L, routine.nextRunAt)

        val run = obj("get-routines-id-runs").getJSONArray("runs").objects().map(RoutineRun::from).single()
        assertEquals(routine.id, run.routineId)
        assertEquals("succeeded", run.status)
        assertEquals("manual", run.trigger)
        assertEquals(now, run.finishedAt)
        assertTrue(run.output.orEmpty().contains("Check the weather"))
    }

    @Test
    fun `tasks, skills and guests parse`() {
        val task = arr("get-tasks").objects().map(OwnerTask::from).single()
        assertEquals("Book flights", task.title)
        assertEquals("high", task.priority)
        assertEquals("todo", task.status)
        assertEquals(now, task.createdAt)

        val skill = arr("get-skills").objects().map(Skill::from).single()
        assertEquals("haiku", skill.name)
        assertEquals("Write in 5-7-5.", skill.body)
        assertEquals(1, skill.botIds.size)

        val guest = obj("get-people").getJSONArray("guests").objects().map(Guest::from).single()
        assertEquals("priya-wire@example.com", guest.email)
        assertEquals("Priya", guest.name)
        assertEquals(2, guest.id)
    }

    @Test
    fun `notification settings parse`() {
        val view = NotificationSettingsView.from(obj("get-notifications-settings"))
        assertEquals("pushover", view.settings.deliverTo)
        assertEquals("system.started", view.events.first().event)
        assertEquals("system", view.events.first().category)
        assertTrue(view.events.first().defaultEnabled)
    }

    @Test
    fun `code harnesses, projects and models parse`() {
        val harness = obj("get-code-status").getJSONArray("harnesses").objects().map(CodeHarness::from).single()
        assertEquals("fake", harness.id)
        assertEquals("Fake", harness.label)
        assertTrue(harness.connected)

        val project = arr("get-code-projects").objects().map(CodeProject::from).single()
        assertEquals("web", project.name)
        assertEquals("acme/web", project.repo)
        assertEquals("main", project.baseBranch)

        val model = arr("get-code-harnesses-id-models").objects().map(CodeModel::from).single()
        assertEquals("Model One", model.label)
        assertTrue(model.isDefault && model.ready)
    }

    @Test
    fun `code threads and a thread snapshot parse`() {
        val thread = arr("get-code-threads").objects().map(CodeThreadSummary::from).single()
        assertEquals("Fix the login callback", thread.title)
        assertEquals("fake", thread.instanceId)
        assertEquals("ta/fix-login", thread.branch)
        assertEquals("done", thread.statusGroup)
        assertTrue(thread.projectId.orEmpty().isNotEmpty())

        val snapshot = CodeThreadSnapshot.from(obj("get-code-threads-id"))
        assertEquals(thread.id, snapshot.thread.id)
        assertEquals(listOf("u1", "k1", "a1"), snapshot.items.map { it.id })
        val tool = snapshot.items[1] as TranscriptItem.Tool
        assertEquals("pnpm test", tool.summary)
        assertEquals(0, tool.exitCode)
        assertEquals("1 passed", tool.output)
        assertEquals("The callback is fixed.", (snapshot.items[2] as TranscriptItem.Assistant).text)
    }

    @Test
    fun `a code thread's event stream parses`() {
        val events = arr("get-code-threads-id-events").objects().map { CodeThreadEvent.from(it) }
        val snapshot = events[0] as CodeThreadEvent.Snapshot
        assertEquals(listOf("u1", "k1", "a1"), snapshot.snapshot.items.map { it.id })
        val items = events[1] as CodeThreadEvent.Items
        assertEquals(listOf("a1"), items.items.map { it.id })
        assertEquals(4, items.cursor)
        assertEquals(CodeThreadEvent.Partial("Checking", ""), events[2])
        val state = events[3] as CodeThreadEvent.State
        assertTrue(state.working)
        assertEquals(1200L, state.context?.used)
        assertEquals(200000L, state.context?.max)
    }

    @Test
    fun `the served routes list parses`() {
        val routes = arr("endpoints").objects()
        assertTrue(routes.any { it.getString("method") == "GET" && it.getString("path") == "/api/v1/code/threads/:id/events" })
    }

    @Test
    fun `every fixture the server writes has a parser test`() {
        val dir = File(WireFixturesTest::class.java.getResource("/wire")!!.toURI())
        assertEquals(FIXTURES, dir.list()!!.map { it.removeSuffix(".json") }.toSet())
    }

    private companion object {
        val FIXTURES = setOf(
            "endpoints",
            "get-auth-me",
            "get-bots",
            "get-bots-id",
            "get-bots-id-chats",
            "get-bots-id-chats-chatid",
            "get-bots-id-memories",
            "get-bots-id-messages",
            "get-bots-id-stream",
            "get-capabilities",
            "get-code-harnesses-id-models",
            "get-code-projects",
            "get-code-status",
            "get-code-threads",
            "get-code-threads-id",
            "get-code-threads-id-events",
            "get-models",
            "get-notifications-settings",
            "get-people",
            "get-routines",
            "get-routines-id-runs",
            "get-skills",
            "get-tasks",
        )
    }
}
